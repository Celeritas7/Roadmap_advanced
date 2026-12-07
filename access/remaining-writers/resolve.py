#!/usr/bin/env python3
"""One bounded local catalog completion and writer decision review. Never an installer."""
import argparse
from collections import Counter
from pathlib import Path
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile

HERE=Path(__file__).resolve().parent
ACCESS=HERE.parent
BASE="f77d0437255c4d1276c6f9a802712cd0571a7f5e"
REVIEW_PIN="4507963073100a54d897020599bffe9b8c8ea4dc"
HOST="aws-1-ap-south-1.pooler.supabase.com"
USER="postgres.wylxvmkcrexwfpjpbhyy"
CAP=32*1024*1024
ACTORS={"anon","authenticated","authenticator","service_role","cp_excel_owner"}
class Hold(Exception): pass
def need(ok,code):
    if not ok: raise Hold(code)
def sha(b):
    return hashlib.sha256(b.encode("utf-8") if isinstance(b,str) else b).hexdigest()
def blob(b):
    return hashlib.sha1(("blob %d\0"%len(b)).encode()+b).hexdigest()
def read(path):
    p=Path(path)
    need(not any(x.is_symlink() for x in (p,*p.parents)) and p.is_file() and p.stat().st_size<=CAP,"LOCAL_INPUT_HOLD")
    return p.read_bytes()
def strict_json(data):
    def pairs(items):
        d={}
        for k,v in items:
            need(k not in d,"DUPLICATE_JSON_KEY")
            d[k]=v
        return d
    return json.loads(data,object_pairs_hook=pairs)
def local_review():
    p=ACCESS/"private-writer-dispositions/review.py"
    need(blob(read(p))==REVIEW_PIN,"PR94_REVIEW_SOURCE_PIN")
    spec=importlib.util.spec_from_file_location("retained_writer_review",p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    m.verify_local_sources()
    return m
def find_pinned(paths,digest):
    need(re.fullmatch("[a-f0-9]{64}",digest),"INPUT_DIGEST_FORMAT")
    found=[]
    for p in sorted(paths):
        if p.is_file() and not p.is_symlink():
            b=read(p)
            if sha(b)==digest: found.append(b)
    need(len(found)==1,"PRIVATE_PACKET_PIN_NOT_UNIQUE")
    return strict_json(found[0])
def ident(r): return (r["schema"],r["name"],r["types"])
def index(rows,key):
    need(isinstance(rows,list),"CATALOG_COLLECTION_HOLD")
    out={key(r):r for r in rows}
    need(len(out)==len(rows),"CATALOG_DUPLICATE_IDENTITY")
    return out
def qlit(value):
    return "'"+json.dumps(value,ensure_ascii=True,separators=(",",":")).replace("'","''")+"'"
def build_query(wanted,targets,allow_verified_pooler_tls=False):
    need(len(wanted)<=2048 and len(targets)==24 and len(set(targets))==24,"CAPTURE_SCOPE_HOLD")
    text=read(HERE/"capture.sql").decode("utf-8")
    for tag,value in (("/*__WANTED__*/",wanted),("/*__TARGETS__*/",sorted(targets))):
        need(text.count(tag)==1,"CAPTURE_TEMPLATE_HOLD")
        text=text.replace(tag,qlit(value))
    flag="/*__VERIFIED_POOLER_TLS_ALLOWED__*/"
    need(text.count(flag)==1 and type(allow_verified_pooler_tls) is bool,"CAPTURE_TLS_TEMPLATE_HOLD")
    return text.replace(flag,"true" if allow_verified_pooler_tls else "false")
def want_rows(cur,prior):
    retained={tuple(r["identity"]):r for r in prior["routine_dispositions"]}
    need(len(retained)==524,"RETAINED_REVIEW_SCOPE")
    wanted=[]
    for r in cur["routines"]:
        k=ident(r);p=retained.get(k,{})
        # Reuse already retained exact definitions. Request missing SQL/PLpgSQL
        # non-extension bodies only inside the previous catalog's identity set.
        wanted.append(dict(schema=k[0],name=k[1],types=k[2],need_body=bool(
            r.get("kind") in ("f","p","w") and r.get("language") in ("sql","plpgsql") and
            not r.get("extension") and not p.get("exact_definition"))))
    need(len({ident(r) for r in wanted})==len(wanted),"RETAINED_ROUTINE_IDENTITY")
    return wanted
def compare(old,new,key,fields):
    a,b=index(old,key),index(new,key)
    def value(row,f):
        need(f in row,"COMPARISON_FIELD_MISSING")
        v=row[f]
        return sorted(v) if f in {"acl","roles","execute_roles","table_privileges","sequence_privileges"} and isinstance(v,list) else v
    changed=[list(k) if isinstance(k,tuple) else k for k in sorted(a.keys()&b.keys()) if
             any(value(a[k],f)!=value(b[k],f) for f in fields)]
    fmt=lambda k:list(k) if isinstance(k,tuple) else k
    return dict(missing=[fmt(k) for k in sorted(a.keys()-b.keys())],
                added=[fmt(k) for k in sorted(b.keys()-a.keys())],changed=changed)
def drift_count(d): return sum(len(x) for x in d.values())
ROUTINE_FIELDS=("kind","language","owner","definer","volatility","default_count","acl","body_sha256","definition_sha256","execute_roles","extension")
REL_FIELDS=("kind","partition","rls","force_rls","owner","acl")
COL_FIELDS=("number","type","not_null","identity","generated","dropped","acl","default_sha256")
POL_FIELDS=("command","permissive","roles","using_sha256","check_sha256")
TRIG_FIELDS=("enabled","type","internal","deferrable","initially_deferred","function_schema","function_name","function_types","definition_sha256","function_body_sha256")
FK_FIELDS=("target_schema","target_relation","delete_action","update_action","columns","target_columns","validated","deferrable","initially_deferred")
ACL_FIELDS=("kind","owner","table_privileges","sequence_privileges","can_set_owner","inherits_owner","member_of_owner","schema_create")
def key_rel(r): return (r["schema"],r["name"])
def key_child(r): return (r["schema"],r["relation"],r["name"])
def freshness(cur,fresh,targets):
    sel=lambda r:r["schema"]=="public" and r["relation"] in targets
    fk=lambda r:sel(r) or (r["target_schema"]=="public" and r["target_relation"] in targets)
    specs=[
      ("routines",lambda r:True,ident,ROUTINE_FIELDS),
      ("relations",lambda r:r["schema"]=="public" and r["name"] in targets,key_rel,REL_FIELDS),
      ("columns",sel,key_child,COL_FIELDS),("policies",sel,key_child,POL_FIELDS),
      ("triggers",sel,key_child,TRIG_FIELDS),("rules",sel,key_child,("enabled","definition_sha256")),
      ("foreign_keys",fk,key_child,FK_FIELDS),
      ("roles",lambda r:True,lambda r:r["name"],("superuser","create_role","create_database","login","inherit","replication","bypass_rls")),
      ("memberships",lambda r:True,lambda r:(r["role"],r["member"],r["grantor"]),("admin_option","inherit_option","set_option")),
      ("default_acls",lambda r:True,lambda r:(r["owner"],r["schema"],r["kind"]),("acl",)),
      ("event_triggers",lambda r:True,lambda r:r["name"],("event","enabled","owner","routine","routine_schema","routine_body_sha256"))]
    out={}
    retained_relations={(r["schema"],r["name"]) for r in cur["relations"]}
    prior_inbound={"roadmap_tasks","roadmap_study_sessions","akatsuki_links","akatsuki_requests",
                  "akatsuki_cursors","weekly_focus_entries","akatsuki_seq","roadmap_comparisons",
                  "roadmap_daily_logs","roadmap_suggestions","roadmap_task_resources","roadmap_comparison_items"}
    def prior_fk_scope(r):
        return ((r["schema"],r["relation"]) in retained_relations or
                (r["target_schema"]=="public" and r["target_relation"] in prior_inbound))
    for name,predicate,key,fields in specs:
        old=[r for r in cur[name] if predicate(r)]
        new=fresh[name]
        if name=="foreign_keys":
            # Keep newly measured inbound dependencies in the private capture,
            # not as false changes outside the sealed query's earlier scope.
            new=[r for r in new if prior_fk_scope(r)]
        out[name]=compare(old,new,key,fields)
    # The previous matrix intentionally omitted cells. Compare exactly its
    # retained intersection; extra measured cells are new evidence, not drift.
    prev=[r for r in cur["acl_cells"] if r["name"] in targets]
    keys={(r["role"],r["name"]) for r in prev}
    out["retained_acl_cells"]=compare(prev,[r for r in fresh["acl_cells"] if (r["role"],r["name"]) in keys],
                                    lambda r:(r["role"],r["name"]),ACL_FIELDS)
    return out
def connection_ok(a,proof,allow_verified_pooler_tls=False):
    return (a.get("server_version")=="170006" and a.get("transaction_read_only")=="on" and
            a.get("transaction_isolation")=="repeatable read" and all(a.get(k) is True for k in
            ("database_matches","current_user_matches","session_user_matches")) and
            type(a.get("tls")) is bool and proof.get("client_tls_verified") is True and
            proof.get("sslmode")=="verify-full" and proof.get("gssencmode")=="disable" and
            proof.get("protocol") in ("TLSv1.2","TLSv1.3") and proof.get("endpoint_matches") is True and
            (a["tls"] is True or allow_verified_pooler_tls is True))
def capture(query,ca,out,allow_verified_pooler_tls=False):
    ca=ca.expanduser().resolve()
    need(ca.is_file(),"TRUSTED_CA_NOT_AVAILABLE")
    path=out/"query-PRIVATE.sql"
    write(path,query.encode("utf-8"))
    print("General_apps: verified client TLS, metadata-only session. Enter the database password locally when prompted.",flush=True)
    # The isolated child proves TLS on the exact connection BEFORE issuing SQL.
    # Only the fixed read-only query is sent on stdin. The password is read from
    # /dev/tty by the child; it is never a command argument or environment value.
    proc=subprocess.run([sys.executable,"-B",str(HERE/"transport.py"),str(ca),
                         "allow-verified-pooler-tls" if allow_verified_pooler_tls else "require-backend-tls"],
                        input=query.encode("utf-8"),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=240)
    if proc.returncode!=0:
        try:
            err=strict_json(proc.stdout)
            code=err.get("reason")
        except Exception:
            code=None
        raise Hold(code if code in {"LIBPQ_NOT_AVAILABLE","LOCAL_PASSWORD_REQUIRED",
                 "CLIENT_TLS_CONNECTION_HOLD","CLIENT_TLS_PROOF_HOLD","READ_ONLY_QUERY_HOLD",
                 "READ_ONLY_RESULT_HOLD","TRANSPORT_INPUT_HOLD"} else "READ_ONLY_CAPTURE_STOPPED")
    need(len(proc.stdout)<=CAP+4096,"READ_ONLY_CAPTURE_STOPPED")
    proof_bytes,sep,raw=proc.stdout.partition(b"\n")
    need(sep and len(raw)<=CAP,"READ_ONLY_CAPTURE_STOPPED")
    proof=strict_json(proof_bytes)
    fresh=strict_json(raw)
    a=fresh.get("connection",{})
    print("CONNECTION_DIAGNOSTIC",json.dumps({
        "client_tls_verified":proof.get("client_tls_verified") is True,
        "client_tls_verify_full":proof.get("sslmode")=="verify-full",
        "database_matches":a.get("database_matches") is True,
        "current_user_matches":a.get("current_user_matches") is True,
        "session_user_matches":a.get("session_user_matches") is True,
        "server_version_matches":a.get("server_version")=="170006",
        "read_only":a.get("transaction_read_only")=="on",
        "repeatable_read":a.get("transaction_isolation")=="repeatable read",
        "backend_tls":a.get("tls"),
        "pooler_hop_explicitly_accepted":allow_verified_pooler_tls
    }),flush=True)
    need(connection_ok(a,proof,allow_verified_pooler_tls),"READ_ONLY_TLS_TARGET_HOLD")
    transport={"proof":proof,"backend_tls":a["tls"],"pooler_hop_explicitly_accepted":allow_verified_pooler_tls,
               "capture_sha256":sha(raw)}
    transport_bytes=(json.dumps(transport,sort_keys=True,indent=2)+"\n").encode()
    write(out/"capture-PRIVATE.json",raw)
    write(out/"transport-PRIVATE.json",transport_bytes)
    print("Private capture retained (keep local):",out,flush=True)
    print("CAPTURE_PIN",sha(raw),flush=True)
    return fresh,sha(raw),transport,sha(transport_bytes)
def write(path,data):
    with path.open("xb") as f: f.write(data)
def supplement():
    refs=strict_json(read(HERE/"references.json"))
    need(len(refs)==5 and len({r["name"] for r in refs})==5,"REFERENCE_SCOPE")
    return refs
def reference_decisions(fresh):
    by=index(fresh["routines"],ident)
    decisions=[]
    for r in supplement():
        k=("public",r["name"],r["types"]);a=by.get(k)
        matched=bool(a and a["body_sha256"]==r["body"] and a["owner"]=="postgres" and a["language"]==r["language"] and a["definer"] is r["definer"])
        decisions.append({"identity":k,"reference":r,"matched":matched,"decision":r["decision"] if matched else "HOLD_REFERENCE_DRIFT","semantic_closure_verified":False})
    return decisions
def verify_reference_sources(roots):
    revs={}
    for r in supplement():
        root=roots[r["repo"]]
        if r["repo"] not in revs:
            revs[r["repo"]]=subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip()
        need(revs[r["repo"]]==r["revision"],"REFERENCE_REVISION")
        raw=read(root/r["path"]);need(blob(raw)==r["blob"],"REFERENCE_BLOB")
        pat=r"^create (?:or replace )?function\s+(?:public\.)?"+re.escape(r["name"])+r"\s*\(([\s\S]*?)\)\s*returns\s+([\s\S]*?)\bas\s+(\$[a-z_]*\$)"
        text=raw.decode("utf-8");matches=list(re.finditer(pat,text,re.I|re.M))
        need(len(matches)==1,"REFERENCE_ROUTINE")
        m=matches[0];end=text.find(m[3],m.end())
        attrs=" ".join(m[2].lower().split())
        types=[]
        for a in m[1].split(",") if m[1].strip() else []:
            parts=re.split(r"\s+default\s+",a.strip(),flags=re.I,maxsplit=1)[0].split(None,1)
            need(len(parts)==2,"REFERENCE_ARGUMENT")
            types.append({"timestamptz":"timestamp with time zone","int":"integer"}.get(parts[1].lower(),parts[1].lower()))
        need(", ".join(types)==r["types"] and end>m.end() and sha(text[m.end():end].replace("\r",""))==r["body"]
             and ("security definer" in attrs)==r["definer"] and re.search(r"\blanguage\s+"+r["language"]+r"\b",attrs),"REFERENCE_BODY")
    print("PASS: five supplemental exact repository routine bodies and signatures")
def relation_findings(fresh,prior_cells,targets):
    rel=index(fresh["relations"],key_rel)
    need(set(rel)=={("public",n) for n in targets},"TARGET_RELATION_SCOPE")
    cells=index(fresh["acl_cells"],lambda r:(r["role"],r["name"]))
    need(set(cells)=={(a,n) for a in ACTORS for n in targets},"EFFECTIVE_MATRIX_INCOMPLETE")
    expected_columns={(a,r["relation"],r["name"]) for a in ACTORS for r in fresh["columns"]
        if not r["dropped"] and rel[("public",r["relation"])]["kind"] in ("r","p","v","m","f")}
    cm=index(fresh["column_cells"],lambda r:(r["role"],r["relation"],r["name"]))
    need(set(cm)==expected_columns,"COLUMN_MATRIX_INCOMPLETE")
    old_keys={(r["role"],r["name"]) for r in prior_cells if r["name"] in targets}
    def has(actor,name,p):
        r=cells[(actor,name)];return p in r["table_privileges"]+r["sequence_privileges"]
    candidate=[]
    # Preserve SELECT/INSERT/UPDATE/DELETE until caller transition is bound.
    # DDL-ish grants and sequence reset are separately scoped decisions.
    for n in ("roadmap_suggestions","roadmap_suggestion_answers"):
        for p in ("TRUNCATE","TRIGGER","REFERENCES","MAINTAIN"):
            if has("authenticated",n,p):candidate.append(("authenticated",n,p))
    for a in ("anon","authenticated"):
        if has(a,"roadmap_suggestion_answers_id_seq","UPDATE"):candidate.append((a,"roadmap_suggestion_answers_id_seq","UPDATE"))
    view=rel[("public","akatsuki_task_status")]
    dependencies=fresh["view_relations"]
    view_ok=(view["kind"]=="v" and view["owner"]=="postgres" and "security_invoker=true" in (view["reloptions"] or []) and
             cells[("anon","akatsuki_task_status")]["table_privileges"]==[] and
             cells[("authenticated","akatsuki_task_status")]["table_privileges"]==["SELECT"] and
             {(r["schema"],r["relation"]) for r in dependencies}=={("public",n) for n in ("akatsuki_tasks","akatsuki_broadcasts","akatsuki_broadcast_rules")}
             and all(r["rls"] for r in dependencies))
    return {"measured_cells":len(cells),"new_cells":len(set(cells)-old_keys),"measured_column_cells":len(cm),
            "candidate_additional_scoped_removals":candidate,"reminder_view_metadata_matches":view_ok,
            "direct_legacy_suggestion_writes_present":any(has("authenticated",n,p) for n in ("roadmap_suggestions","roadmap_suggestion_answers") for p in ("INSERT","UPDATE","DELETE")),
            "shared_wf_dml_present":any(has("authenticated","weekly_focus_entries",p) for p in ("INSERT","UPDATE","DELETE")),
            "semantic_closure_verified":False}
def bind_definitions(old,fresh,wanted,assembly):
    by=index(fresh["routines"],ident);requests={ident(r) for r in wanted if r["need_body"]}
    received={k for k,r in by.items() if r.get("exact_definition") is not None}
    need(received<=requests,"UNREQUESTED_DEFINITION")
    # New routines or missing/changed definitions are a freshness HOLD, not
    # candidates for replacement by name. Verify every received byte before use.
    enriched=dict(old);rows=[];count=0
    for r in old["routines"]:
        k=ident(r);n=dict(r)
        if k in received:
            d=by[k]["exact_definition"];parts=assembly.body_parts(d)
            need(sha(d)==r["definition_sha256"]==by[k]["definition_sha256"] and parts is not None and
                 sha(parts[1].replace("\r",""))==r["body_sha256"]==by[k]["body_sha256"],"FRESH_DEFINITION_PIN")
            n["exact_definition"]=d;count+=1
        rows.append(n)
    enriched["routines"]=rows
    return enriched,count,len(requests-received)
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--read-only",action="store_true")
    p.add_argument("--allow-verified-pooler-tls",action="store_true",help="Allow the existing pooler route when its backend TLS is not observed; client verify-full remains mandatory.")
    p.add_argument("--dispositions-sha256")
    p.add_argument("--successor-sha256")
    p.add_argument("--ca",type=Path)
    p.add_argument("--verify-references",action="store_true")
    p.add_argument("--akatsuki-root",type=Path)
    p.add_argument("--weekly-focus-root",type=Path)
    args=p.parse_args()
    if args.verify_references:
        need(args.akatsuki_root and args.weekly_focus_root and not args.read_only and not args.allow_verified_pooler_tls,"REFERENCE_ARGUMENTS")
        verify_reference_sources({"Akatsuki":args.akatsuki_root.resolve(),"Weekly_focus":args.weekly_focus_root.resolve()});return
    need(args.read_only and args.dispositions_sha256 and args.successor_sha256 and args.ca and not args.akatsuki_root and not args.weekly_focus_root,"READ_ONLY_ARGUMENTS")
    os.umask(0o077)
    rev=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ACCESS.parent,text=True).strip()
    need(subprocess.run(["git","merge-base","--is-ancestor",BASE,rev],cwd=ACCESS.parent).returncode==0,"CHECKOUT_BASE_HOLD")
    need(not subprocess.check_output(["git","status","--porcelain","--untracked-files=no"],cwd=ACCESS.parent,text=True).strip(),"CHECKOUT_DIRTY_HOLD")
    review=local_review()
    authority=review.module("minimum-closure/Roadmap_RM_A5C_final_authority.py","remaining_authority")
    assembly=review.module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py","remaining_assembly")
    prior=find_pinned(authority.ASSEMBLY.glob("writer-dispositions-*/dispositions-PRIVATE.json"),args.dispositions_sha256)
    successor=find_pinned((authority.ASSEMBLY/review.DRAFT_DIR).glob("app-contract-successor-*/successor-PRIVATE.json"),args.successor_sha256)
    need(prior["protocol"]=="rm.a5c.private-writer-dispositions.v1" and prior["status"]=="HOLD" and
         len(prior["reviewed_prior_replacements"])==4 and len(prior["reviewed_prior_acl_changes"])==30 and
         prior["private_semantic_writer_closure_verified"] is False and prior["installation_authorized"] is False and prior["activation_authorized"] is False,"PR94_PACKET_STATE")
    need(successor["protocol"]=="rm.a5c.private-package-successor.v1" and successor["status"]=="HOLD" and
         successor["entryRefusalRetained"] is True and successor["emptyStateInverseOnly"] is True and
         sha(successor["forward_review"])==successor["forward"] and sha(successor["inverse_review"])==successor["inverse"] and
         all(successor[k] is False for k in ("installation_authorized","activation_authorized","sql_executed","database_connected","private_semantic_writer_closure_verified")),"PR93_PACKET_STATE")
    old,cur=authority.load();bound=authority.bind(old,cur)
    root,original,worksheet,drafts,reviews,cd=assembly.load_evidence()
    need(original==old and root==authority.ROOT and cd==authority.ASSEMBLY.parent,"RETAINED_EVIDENCE_IDENTITY")
    targets=review.TARGETS|{"akatsuki_broadcast_rules"}
    wanted=want_rows(cur,prior)
    out=Path(tempfile.mkdtemp(prefix="remaining-writers-",dir=authority.ASSEMBLY))
    fresh,digest,transport,transport_digest=capture(
        build_query(wanted,targets,args.allow_verified_pooler_tls),args.ca,out,args.allow_verified_pooler_tls)
    drift=freshness(cur,fresh,targets)
    decision=relation_findings(fresh,cur["acl_cells"],targets)
    matches=reference_decisions(fresh)
    report={"protocol":"rm.a5c.remaining-writers.v1","status":"HOLD","freshness":drift,
            "relation_findings":decision,"supplemental_references":matches,"prior_dispositions_sha256":args.dispositions_sha256,
            "prior_successor_sha256":args.successor_sha256,"capture_sha256":digest,
            "transport_sha256":transport_digest,"transport":transport,"private_semantic_writer_closure_verified":False}
    result={"status":"HOLD_FRESH_WRITER_EVIDENCE_PREPARED","database_connected":True,"transaction_read_only":True,
            "client_tls_verify_full":True,"backend_tls_observed":transport["backend_tls"],
            "pooler_hop_explicitly_accepted":transport["pooler_hop_explicitly_accepted"],
            "transport_sha256":transport_digest,"backup_recaptured":False,"application_rows_read":False,"hosted_writes":False,
            "installation_authorized":False,"activation_authorized":False,"private_semantic_writer_closure_verified":False,
            "capture_sha256":digest,"catalog_drift_counts":{k:drift_count(v) for k,v in drift.items()},
            "measured_relation_cells":decision["measured_cells"],"new_relation_cells":decision["new_cells"],
            "measured_column_cells":decision["measured_column_cells"],
            "supplemental_reference_matches":sum(x["matched"] for x in matches),
            "candidate_additional_scoped_removals":len(decision["candidate_additional_scoped_removals"]),
            "reminder_view_metadata_matches":decision["reminder_view_metadata_matches"],
            "direct_legacy_suggestion_writes_present":decision["direct_legacy_suggestion_writes_present"],
            "shared_wf_dml_present":decision["shared_wf_dml_present"]}
    if any(result["catalog_drift_counts"].values()):
        result["status"]="HOLD_FRESH_CATALOG_DRIFT_REVIEW_REQUIRED"
    else:
        enriched,added,missing=bind_definitions(old,fresh,wanted,assembly)
        _,defs,details,leads,roots,wanted_old,_,_=assembly.review(enriched,worksheet,reviews)
        newcur=dict(cur);newcur["acl_cells"]=fresh["acl_cells"]
        refs=review.manifest()
        updated=review.compile_plan(enriched,newcur,bound,leads,details,defs,
            prior["reviewed_prior_replacements"],prior["reviewed_prior_acl_changes"],prior["inbound_fk_beforeimages"],refs)
        # Keep historical review classifications intact; supplemental matches
        # are a separate exact-reference disposition, not proof of closure.
        report["updated_conservative_plan"]=updated
        result.update(newly_rebound_definitions=added,requested_definitions_not_returned=missing,
            updated_disposition_counts=dict(sorted(Counter(r["disposition"] for r in updated["routine_dispositions"]).items())),
            updated_root_disposition_counts=dict(sorted(Counter(r["disposition"] for r in updated["routine_dispositions"] if r["browser_definer_root"]).items())),
            exact_body_unavailable_by_language=dict(sorted(Counter(r["language"] for r in fresh["routines"] if ident(r) not in defs).items())))
    raw=(json.dumps(report,ensure_ascii=False,sort_keys=True,indent=2)+"\n").encode()
    write(out/"remaining-decisions-PRIVATE.json",raw);result["private_decisions_sha256"]=sha(raw)
    print("Private review directory (keep local):",out)
    print("=== SHAREABLE SUMMARY ONLY ===")
    print(json.dumps(result,indent=2,sort_keys=True))
if __name__=="__main__":
    try:main()
    except Exception as e:
        print(json.dumps({"status":"HOLD_REMAINING_WRITER_INSPECTION_STOPPED",
          "reason":str(e) if isinstance(e,Hold) and re.fullmatch("[A-Z0-9_]+",str(e)) else "PRIVATE_INPUT_OR_CAPTURE_HOLD",
          "hosted_writes":False,"installation_authorized":False,"activation_authorized":False}))
        sys.exit(1)
