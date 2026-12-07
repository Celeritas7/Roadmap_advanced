import ctypes as C
import importlib.util
import json
from pathlib import Path
import unittest

here=Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,here/(name+".py"))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
m=load("transport");r=load("resolve")

class FakeLibPQ:
    def __init__(self,ssl=True,protocol=b"TLSv1.3",status=0,endpoint=b"localhost"):
        self.ssl=ssl;self.protocol=protocol;self.status=status;self.endpoint=endpoint
        self.queries=[];self.closed=0;self.values={};self.buffer=C.create_string_buffer(b'{"connection":{}}')
    def PQconnectdbParams(self,keys,vals,expand):
        assert expand==0
        self.values={k.decode():v.decode() for k,v in zip(keys,vals) if k}
        return 123
    def PQstatus(self,c):return self.status
    def PQfinish(self,c):self.closed+=1
    def PQsslInUse(self,c):return int(self.ssl)
    def PQsslAttribute(self,c,a):return self.protocol
    def PQhost(self,c):return self.endpoint
    def PQport(self,c):return b"5432"
    def PQdb(self,c):return b"postgres"
    def PQuser(self,c):return b"postgres"
    def PQexec(self,c,q):self.queries.append(q);return 2 if q.startswith(b"with") else 1
    def PQresultStatus(self,res):return res
    def PQclear(self,res):pass
    def PQntuples(self,res):return 1
    def PQnfields(self,res):return 1
    def PQgetisnull(self,res,a,b):return 0
    def PQgetlength(self,res,a,b):return len(self.buffer.value)
    def PQgetvalue(self,res,a,b):return C.addressof(self.buffer)

class TransportTests(unittest.TestCase):
    def parts(self,allow=False):
        wanted=[dict(schema="public",name="a'bc",types="",need_body=True)]
        return m.split_fixed_query(r.build_query(wanted,{str(i) for i in range(24)},allow).encode(),allow)
    def params(self):
        return m.fixed_params("/local/test-ca.crt","fake",host="localhost",user="postgres")
    def test_verified_transport_and_rollback(self):
        pq=FakeLibPQ();parts=self.parts(True)
        proof,raw=m.capture(pq,self.params(),parts)
        self.assertTrue(proof["client_tls_verified"])
        self.assertEqual(pq.values["sslmode"],"verify-full")
        self.assertEqual(pq.values["gssencmode"],"disable")
        self.assertEqual(pq.values["sslrootcert"],"/local/test-ca.crt")
        self.assertEqual(pq.queries,[*parts,b"rollback;"])
        self.assertEqual(pq.closed,1)
        self.assertEqual(json.loads(raw),{"connection":{}})
    def test_unverified_never_executes_sql(self):
        for pq in [FakeLibPQ(ssl=False),FakeLibPQ(status=1),FakeLibPQ(protocol=b"TLSv1.1"),FakeLibPQ(endpoint=b"other")]:
            with self.assertRaises(m.TransportHold):
                m.capture(pq,self.params(),self.parts())
            self.assertEqual(pq.queries,[])
            self.assertEqual(pq.closed,1)
        pq=FakeLibPQ()
        with self.assertRaises(m.TransportHold):
            m.capture(pq,dict(self.params(),sslmode="require"),self.parts())
        self.assertEqual(pq.queries,[])
    def test_child_only_exact_template(self):
        valid=r.build_query([],{str(i) for i in range(24)},True).encode()
        for broken,allow in [(valid,False),(valid.replace(b"read only",b"read write"),True),
                             (valid.replace(b"rollback;",b"commit;"),True),(valid+b"select 1;",True)]:
            with self.assertRaises(m.TransportHold):m.split_fixed_query(broken,allow)
    def test_real_libpq_available(self):
        m.LibPQ()

if __name__=="__main__":unittest.main()
