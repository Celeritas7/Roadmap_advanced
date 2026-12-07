#!/usr/bin/env python3
"""Bounded read-only client transport. No credentials or private bytes are logged.

Use the existing PostgreSQL client runtime (libpq), independently prove TLS
before issuing SQL, and keep the parent wall-clock timeout.
"""
import ctypes as C
import getpass
import json
import os
from pathlib import Path
import sys
import warnings

HOST="aws-1-ap-south-1.pooler.supabase.com"
USER="postgres.wylxvmkcrexwfpjpbhyy"
PORT="5432"
DB="postgres"
CAP=32*1024*1024
HERE=Path(__file__).resolve().parent

class TransportHold(Exception): pass
def need(ok,code):
    if not ok:raise TransportHold(code)

class LibPQ:
    def __init__(self):
        try:self.lib=C.CDLL("libpq.so.5")
        except OSError:raise TransportHold("LIBPQ_NOT_AVAILABLE") from None
        p,s,i=C.c_void_p,C.c_char_p,C.c_int
        sigs={
            "PQconnectdbParams":([C.POINTER(s),C.POINTER(s),i],p),
            "PQstatus":([p],i),"PQfinish":([p],None),
            "PQsslInUse":([p],i),"PQsslAttribute":([p,s],s),
            "PQhost":([p],s),"PQport":([p],s),"PQdb":([p],s),"PQuser":([p],s),
            "PQexec":([p,s],p),"PQresultStatus":([p],i),"PQclear":([p],None),
            "PQntuples":([p],i),"PQnfields":([p],i),
            "PQgetisnull":([p,i,i],i),"PQgetlength":([p,i,i],i),"PQgetvalue":([p,i,i],p)
        }
        try:
            for name,(args,restype) in sigs.items():
                f=getattr(self.lib,name);f.argtypes=args;f.restype=restype
                setattr(self,name,f)
        except AttributeError:raise TransportHold("LIBPQ_NOT_AVAILABLE") from None

def fixed_params(ca,password,host=HOST,port=PORT,user=USER,db=DB,hostaddr=None):
    # The entry point uses only the fixed project/pooler address; hostaddr
    # and alternative endpoints are supplied only by isolated transport tests.
    params={"host":host,"port":port,"dbname":db,"user":user,"password":password,
            "sslmode":"verify-full","sslrootcert":str(ca),"gssencmode":"disable",
            "ssl_min_protocol_version":"TLSv1.2","connect_timeout":"15",
            "options":"-c default_transaction_read_only=on","client_encoding":"UTF8",
            "keepalives":"1","keepalives_idle":"15","keepalives_interval":"5","keepalives_count":"3",
            "tcp_user_timeout":"30000"}
    if hostaddr is not None:params["hostaddr"]=hostaddr
    return params

def connect_verified(pq,params):
    need(params.get("sslmode")=="verify-full" and params.get("gssencmode")=="disable",
         "CLIENT_TLS_PROOF_HOLD")
    keys=[k.encode() for k in params]
    vals=[str(v).encode("utf-8") for v in params.values()]
    T=C.c_char_p*(len(keys)+1)
    conn=pq.PQconnectdbParams(T(*keys,None),T(*vals,None),0)
    need(bool(conn),"CLIENT_TLS_CONNECTION_HOLD")
    try:
        need(pq.PQstatus(conn)==0,"CLIENT_TLS_CONNECTION_HOLD")
        need(pq.PQsslInUse(conn)==1,"CLIENT_TLS_PROOF_HOLD")
        protocol=pq.PQsslAttribute(conn,b"protocol")
        need(protocol in (b"TLSv1.2",b"TLSv1.3"),"CLIENT_TLS_PROOF_HOLD")
        actual=(pq.PQhost(conn),pq.PQport(conn),pq.PQdb(conn),pq.PQuser(conn))
        expected=tuple(params[k].encode("utf-8") for k in ("host","port","dbname","user"))
        need(actual==expected,"CLIENT_TLS_PROOF_HOLD")
        return conn,{"client_tls_verified":True,"sslmode":"verify-full","gssencmode":"disable",
                     "protocol":protocol.decode("ascii"),"endpoint_matches":True}
    except BaseException:
        pq.PQfinish(conn)
        raise

def run_sql(pq,conn,sql,rows=False):
    result=pq.PQexec(conn,sql)
    need(bool(result),"READ_ONLY_QUERY_HOLD")
    try:
        need(pq.PQresultStatus(result)==(2 if rows else 1),"READ_ONLY_QUERY_HOLD")
        if not rows:return None
        need(pq.PQntuples(result)==1 and pq.PQnfields(result)==1 and pq.PQgetisnull(result,0,0)==0,
             "READ_ONLY_RESULT_HOLD")
        size=pq.PQgetlength(result,0,0)
        need(0<size<=CAP,"READ_ONLY_RESULT_HOLD")
        value=pq.PQgetvalue(result,0,0)
        need(bool(value),"READ_ONLY_RESULT_HOLD")
        return C.string_at(value,size)
    finally:pq.PQclear(result)

def split_fixed_query(raw,allow_pooler):
    # Exact checked-in template, with only two canonical JSON literals
    # and the explicit pooler-hop boolean permitted to differ.
    need(len(raw)<=CAP and type(allow_pooler) is bool,"TRANSPORT_INPUT_HOLD")
    template=(HERE/"capture.sql").read_text(encoding="utf-8")
    flag="/*__VERIFIED_POOLER_TLS_ALLOWED__*/"
    need(template.count(flag)==1,"TRANSPORT_INPUT_HOLD")
    template=template.replace(flag,"true" if allow_pooler else "false")
    a,sep,rest=template.partition("/*__WANTED__*/")
    b,sep2,c=rest.partition("/*__TARGETS__*/")
    need(sep and sep2,"TRANSPORT_INPUT_HOLD")
    text=raw.decode("utf-8")
    need(text.startswith(a) and text.endswith(c),"TRANSPORT_INPUT_HOLD")
    middle=text[len(a):len(text)-len(c)]
    left,mid,right=middle.partition(b)
    need(mid and b not in right,"TRANSPORT_INPUT_HOLD")
    def literal(s):
        need(s.startswith("'") and s.endswith("'"),"TRANSPORT_INPUT_HOLD")
        value=json.loads(s[1:-1].replace("''","'"))
        canonical="'"+json.dumps(value,ensure_ascii=True,separators=(",",":")).replace("'","''")+"'"
        need(s==canonical,"TRANSPORT_INPUT_HOLD")
        return value
    wanted,targets=literal(left),literal(right)
    need(isinstance(wanted,list) and len(wanted)<=2048 and all(
        isinstance(r,dict) and set(r)=={"schema","name","types","need_body"} and
        all(isinstance(r[k],str) for k in ("schema","name","types")) and type(r["need_body"]) is bool
        for r in wanted),"TRANSPORT_INPUT_HOLD")
    need(isinstance(targets,list) and len(targets)==24 and all(isinstance(x,str) for x in targets) and
         len(set(targets))==24,"TRANSPORT_INPUT_HOLD")
    prefix,sep,body=text.partition("\nwith\n")
    select,tail,after=body.rpartition(";\nrollback;")
    need(sep and tail and after.strip()=="" and
         prefix.count("begin transaction isolation level repeatable read read only;")==1,"TRANSPORT_INPUT_HOLD")
    return prefix.encode("utf-8"),("with\n"+select+";").encode("utf-8")

def capture(pq,params,parts):
    conn,proof=connect_verified(pq,params)
    try:
        run_sql(pq,conn,parts[0])
        raw=run_sql(pq,conn,parts[1],rows=True)
        run_sql(pq,conn,b"rollback;")
        return proof,raw
    finally:pq.PQfinish(conn)  # closing on failure also rolls back

def main():
    need(len(sys.argv)==3 and sys.argv[2] in ("allow-verified-pooler-tls","require-backend-tls"),
         "TRANSPORT_INPUT_HOLD")
    ca=Path(sys.argv[1]).resolve()
    need(ca.is_file(),"TRANSPORT_INPUT_HOLD")
    parts=split_fixed_query(sys.stdin.buffer.read(CAP+1),sys.argv[2]=="allow-verified-pooler-tls")
    for key in list(os.environ):
        if key.startswith("PG"):os.environ.pop(key,None)
    pq=LibPQ()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error",getpass.GetPassWarning)
            password=getpass.getpass("General_apps database password (hidden, local only): ")
    except (getpass.GetPassWarning,EOFError,KeyboardInterrupt):
        raise TransportHold("LOCAL_PASSWORD_REQUIRED") from None
    need(bool(password) and "\0" not in password,"LOCAL_PASSWORD_REQUIRED")
    params=fixed_params(ca,password)
    del password
    try:proof,raw=capture(pq,params,parts)
    finally:params.pop("password",None)
    sys.stdout.buffer.write(json.dumps(proof,sort_keys=True).encode("ascii")+b"\n"+raw)

if __name__=="__main__":
    try:main()
    except Exception as e:
        code=str(e) if isinstance(e,TransportHold) else "READ_ONLY_QUERY_HOLD"
        print(json.dumps({"reason":code}))
        sys.exit(1)
