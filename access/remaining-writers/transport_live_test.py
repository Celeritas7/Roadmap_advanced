"""Loopback-only synthetic PostgreSQL TLS endpoint: exercise real libpq.
No cloud connections and no claim of a real PostgreSQL execution fixture.
"""
import importlib.util
from pathlib import Path
import socket
import ssl
import struct
import subprocess
import tempfile
import threading
import unittest

spec=importlib.util.spec_from_file_location("transport",Path(__file__).with_name("transport.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def exact(sock,n):
    b=bytearray()
    while len(b)<n:
        chunk=sock.recv(n-len(b))
        if not chunk:raise EOFError
        b.extend(chunk)
    return bytes(b)
def message(sock,typ,payload):
    sock.sendall(typ+struct.pack("!I",len(payload)+4)+payload)
def cstring(s):return s.encode("ascii")+b"\0"

class Endpoint:
    def __init__(self,cert,key,refuse=False):
        self.s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
        self.s.bind(("127.0.0.1",0));self.s.listen(1);self.s.settimeout(10)
        self.port=str(self.s.getsockname()[1]);self.queries=[];self.startup=False;self.error=None
        self.ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);self.ctx.load_cert_chain(cert,key)
        self.refuse=refuse
        self.thread=threading.Thread(target=self.run,daemon=True);self.thread.start()
    def run(self):
        try:
            raw,_=self.s.accept()
            with raw:
                raw.settimeout(10)
                need=exact(raw,8)
                if need!=struct.pack("!II",8,80877103):raise ValueError("unexpected SSL request")
                raw.sendall(b"N" if self.refuse else b"S")
                if self.refuse:return
                with self.ctx.wrap_socket(raw,server_side=True) as s:
                    n=struct.unpack("!I",exact(s,4))[0]
                    packet=exact(s,n-4)
                    if not packet.startswith(struct.pack("!I",196608)):raise ValueError("unexpected startup")
                    self.startup=True
                    message(s,b"R",struct.pack("!I",0))
                    for k,v in (("server_version","17.6"),("server_encoding","UTF8"),("client_encoding","UTF8"),
                                ("DateStyle","ISO, MDY"),("TimeZone","UTC"),("integer_datetimes","on"),
                                ("standard_conforming_strings","on")):
                        message(s,b"S",cstring(k)+cstring(v))
                    message(s,b"K",struct.pack("!II",123,456))
                    message(s,b"Z",b"I")
                    while True:
                        typ=exact(s,1);n=struct.unpack("!I",exact(s,4))[0];data=exact(s,n-4)
                        if typ==b"X":return
                        if typ!=b"Q":raise ValueError("unexpected query message")
                        query=data[:-1];self.queries.append(query)
                        if query.startswith(b"begin"):
                            message(s,b"C",b"BEGIN\0");message(s,b"Z",b"T")
                        elif query.startswith(b"select"):
                            value=b'{"connection":{"tls":false}}'
                            desc=struct.pack("!h",1)+b"result\0"+struct.pack("!IhIhih",0,0,3802,-1,-1,0)
                            message(s,b"T",desc)
                            message(s,b"D",struct.pack("!hI",1,len(value))+value)
                            message(s,b"C",b"SELECT 1\0");message(s,b"Z",b"T")
                        elif query==b"rollback;":
                            message(s,b"C",b"ROLLBACK\0");message(s,b"Z",b"I")
                        else:raise ValueError("unexpected SQL")
        except (EOFError,ssl.SSLError,ConnectionError) as e:
            self.error=e
        except Exception as e:self.error=e
        finally:self.s.close()
    def finish(self):
        self.thread.join(12)
        if self.thread.is_alive():raise AssertionError("fixture did not exit")

class RealLibPQTests(unittest.TestCase):
    def test_verified_host_certificate_and_no_downgrade(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def cert(name):
                crt=root/(name+".crt");key=root/(name+".key")
                subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes",
                                "-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost",
                                "-days","1","-keyout",str(key),"-out",str(crt)],
                               check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)
                return crt,key
            crt,key=cert("server");wrong,_=cert("untrusted")
            pq=m.LibPQ()
            for case,ca,host,refuse in (("verified",crt,"localhost",False),
                                       ("bad_hostname",crt,"wrong.invalid",False),
                                       ("bad_ca",wrong,"localhost",False),
                                       ("no_tls",crt,"localhost",True)):
                with self.subTest(case=case):
                    endpoint=Endpoint(crt,key,refuse)
                    params=m.fixed_params(ca,"synthetic-only",host=host,port=endpoint.port,
                                          user="postgres",hostaddr="127.0.0.1")
                    parts=(b"begin transaction read only;",b"select '{}'::jsonb;")
                    try:
                        if case=="verified":
                            proof,raw=m.capture(pq,params,parts)
                            self.assertTrue(proof["client_tls_verified"])
                            self.assertIn(proof["protocol"],("TLSv1.2","TLSv1.3"))
                            self.assertEqual(raw,b'{"connection":{"tls":false}}')
                        else:
                            with self.assertRaises(m.TransportHold):m.capture(pq,params,parts)
                    finally:endpoint.finish()
                    if case=="verified":
                        self.assertTrue(endpoint.startup)
                        self.assertEqual(endpoint.queries,[*parts,b"rollback;"])
                        self.assertIsNone(endpoint.error)
                    else:
                        self.assertFalse(endpoint.startup)
                        self.assertEqual(endpoint.queries,[])

if __name__=="__main__":unittest.main()
