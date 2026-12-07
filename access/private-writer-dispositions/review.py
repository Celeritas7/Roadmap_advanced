#!/usr/bin/env python3
"""Private RM-A5C disposition review. Offline only, no SQL execution.

Known routine versions are byte-pinned source evidence, not a claim about
installed callers. Reuse the owner's sealed catalog/worksheet/recovery and
final metadata. Do not export private definitions or grants.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import types

BASE = "10122ab6a0ba7771bd55e0f82977872a63c16c5b"
HERE = Path(__file__).resolve().parent
ACCESS = HERE.parent
REF_PIN = "4e983a49838206881711dbac3aa2b9f55f45669e27a15d7a82f2eb940dfd7b61"
PINS = {
    "minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py": "c6902d99a170dfd111aea9db2265575ac80c7cc7",
    "minimum-closure/Roadmap_RM_A5C_final_authority.py": "2f06ba648be85fbe2f5b81ddb0f2b8cb8e3bb02d",
    "minimum-closure/Roadmap_RM_A5C_integrated_candidate.py": "c2bd818270e2ffeb6a305fd8fad89528c8c06267",
    "private-package-successor/local.mjs": "57db4bfc0013b5d7b50af23caa6b323e108c28ee",
    "private-package-successor/compose.mjs": "0b1718000baf2ebf796865653d6b83b0f3857095",
    "checked-actions/component.sql": "2d568b450312753b208ec0b241146dcb31a85766",
    "akatsuki-compatibility/component.sql": "18751ed33970efee61a98ff528bd6702914935d4",
}
ASSEMBLY_PIN = "9aff7ffce6549581ee97abebea2781cf64bcb439ceb1337339cfcb1161190802"
FINAL_DRAFT_PIN = "1dd2c3bd7cef0f7d5a000d0216082a09479b4062223009e98a70394196bfbae1"
DRAFT_DIR = "integrated-candidate-k2ku4g3q/production-shaped-review-gX9baE/final-commit-shaped-draft-C71wwc"
ACTORS = {"anon", "authenticated", "service_role", "authenticator", "cp_excel_owner"}
BROWSER = {"anon", "authenticated"}
CORE = {"roadmap_tasks", "roadmap_study_sessions", "akatsuki_links", "akatsuki_requests",
        "akatsuki_cursors", "weekly_focus_entries", "akatsuki_seq"}
SUGGESTION = {"roadmap_suggestions", "roadmap_suggestion_answers", "roadmap_suggestion_answers_id_seq"}
REMINDER = {"akatsuki_tasks", "akatsuki_broadcasts", "akatsuki_task_conditions", "akatsuki_task_events",
            "akatsuki_task_status", "akatsuki_reminder_settings"}
OTHER = {"akatsuki_state", "akatsuki_audio", "akatsuki_places", "roadmap_daily_logs",
         "roadmap_task_resources", "roadmap_comparisons", "roadmap_comparison_items"}
TARGETS = CORE | SUGGESTION | REMINDER | OTHER
DDL = {"TRUNCATE", "TRIGGER", "MAINTAIN", "REFERENCES"}
DML = {"INSERT", "UPDATE", "DELETE"}
NEW_ROUTINES = {
    ("public", "ga_roadmap_receive_task_event", "bigint"),
    ("public", "ga_roadmap_ack_task_event", "bigint"),
    ("public", "ga_roadmap_stream_next", ""),
    ("public", "ga_roadmap_native_patch", "jsonb"),
    ("public", "ga_roadmap_minimum_snapshot", ""),
    ("public", "ga_roadmap_prepare_action", "uuid, uuid, bigint, text, text, text"),
    ("public", "ga_roadmap_action_status", "uuid"),
    ("public", "ga_roadmap_action_context", "uuid"),
    ("public", "ga_roadmap_confirm_action_suggestion", "uuid, jsonb"),
}
# Explicit scope decisions for exact reference versions. Not authorization to
# revoke, retire, install or change any function. Keep unrelated features.
GUIDANCE = {
    "retain-hub-protocol": ("RETAIN_BOUNDED_HUB_LANE", 2,
        "Retain the shared invoker protocol for unrelated traffic and exact checked requests. "
        "The new row fence and command/journal guard cover the reviewed mirror lane, not every cursor, sequence, app or caller effect. Verify dependent grants and old deployed callers."),
    "replacement-if-exact-private-bind": ("HOLD_UNBOUND_REPLACEMENT", 0,
        "The old dispatch body must be bound to its exact private replacement; a public-source match alone is insufficient."),
    "hold-legacy-suggestion-writer": ("HOLD_LEGACY_SUGGESTION_WRITER", 0,
        "Do not run this writer alongside checked suggestion confirmation until its exact target and journal scope are resolved. Preserve earlier answers, receipts and pending work; no blanket deletion or global grant change."),
    "hold-legacy-mirror-writer": ("HOLD_LEGACY_MIRROR_WRITER", 0,
        "Keep the legacy mirror/completion caller disabled; use checked receive/ACK and checked actions only for individually reviewed sources. Do not adopt an older receipt."),
    "hold-new-object-collision": ("HOLD_NEW_OBJECT_COLLISION", 0,
        "Existing identity collides with the planned new route. Stop; no CREATE OR REPLACE by name."),
    "review-study-session-writer": ("HOLD_STUDY_SESSION_DEPENDENCY", 1,
        "Preserve legitimate study records. Verify the exact session-owner gate, caller and indirect mutations before retaining this alternate writer."),
    "review-shared-hub-writer": ("HOLD_SHARED_HUB_DEPENDENCY", 1,
        "Preserve unrelated application traffic. Review exact route, nested routine and side effects; do not revoke a shared API globally."),
    "preserve-reminder-management": ("PRESERVE_REMINDER_SCOPE_REVIEW", 3,
        "Preserve existing Akatsuki reminder scheduling, history and settings; the new Roadmap integration reads status only. Review trigger/callee effects and deployed account scope. No push or scheduler activation."),
    "preserve-place-management": ("PRESERVE_PLACE_SCOPE_REVIEW", 3,
        "Preserve existing place management and dependent applications. This source is outside the checked mirror lane; verify indirect effects and grants rather than retire it by name."),
}
GLOBAL_GATES = [
    {"id":"G-SUGGESTION-DML","priority":0,"decision":"HOLD_TARGETED_LEGACY_SUGGESTION_WRITES",
     "action":"Bind exact current table/column ACLs, old suggestion publication/answer/done writers, trigger and FK effects. Keep reads, older answers and queues. Choose a scoped checked-history boundary before admitting a source; do not infer closure from the new receipt alone."},
    {"id":"G-WF-JOURNAL","priority":0,"decision":"HOLD_JOURNAL_AUTHORITY",
     "action":"Retain ordinary signed Weekly Focus CAS writes and existing journal bytes. Inventory legacy or alternate writes to __rm_request: intent/receipt keys, row replacement, DELETE/TRUNCATE and definer paths. Exact C6 receipt shape is not independent app identity. Review containment before any admission."},
    {"id":"G-MIRROR","priority":1,"decision":"BOUND_CHECKED_MIRROR_LANE_ONLY",
     "action":"Keep row fences, native owner checks, exact dispatch replacements and reviewed command guard. Preserve unrelated hub traffic; review cursor and sequence effects, role/DDL bypass and any older deployed clients."},
    {"id":"G-REMINDER","priority":2,"decision":"PRESERVE_EXISTING_REMINDER_MANAGEMENT",
     "action":"Verify actual owner-scoped akatsuki_task_status view, its security mode, source identity and underlying RLS. Preserve existing reminder data and editor. No new reminder write, scheduler, feed or push activation."},
    {"id":"G-OTHER-APPS","priority":2,"decision":"PRESERVE_UNRELATED_APPS",
     "action":"Do not revoke shared place, calendar, Excel, cost, or other application APIs on lexical matches. Review role paths, cross-schema calls, DDL, rules, defaults, triggers, FK and external/queued writers."},
    {"id":"G-FRESHNESS","priority":0,"decision":"HOLD_FRESH_ACTUAL_CATALOG_AND_CALLERS",
     "action":"Captured evidence is a historical observation. Bind any missing metadata only with separately approved bounded read, verify exact package, quiescence, hosted OAuth/runtime and signed acceptance; installation remains separately authorized."},
]
class Hold(Exception):
    pass

def need(ok, code):
    if not ok:
        raise Hold(code)

def sha(value):
    return hashlib.sha256(value.encode("utf-8") if isinstance(value,str) else value).hexdigest()

def blob(value):
    return hashlib.sha1(("blob %d\0" % len(value)).encode()+value).hexdigest()

def strict_json(data):
    def pairs(items):
        d={}
        for k,v in items:
            need(k not in d, "DUPLICATE_JSON_KEY")
            d[k]=v
        return d
    return json.loads(data,object_pairs_hook=pairs)

def read(path, limit=32*1024*1024):
    path=Path(path)
    need(not any(p.is_symlink() for p in (path,*path.parents)), "SYMLINK_HOLD")
    need(path.is_file() and path.stat().st_size<=limit, "FILE_HOLD")
    return path.read_bytes()

def identity(r):
    return (r["schema"],r["name"],r["types"])

def sig(k):
    return k[0]+"."+k[1]+"("+k[2]+")"

def indexed(rows,key):
    result={key(r):r for r in rows}
    need(len(result)==len(rows),"DUPLICATE_IDENTITY")
    return result

def manifest():
    raw=read(HERE/"references.json")
    need(sha(raw)==REF_PIN,"REFERENCE_PIN")
    data=strict_json(raw)
    need(data["protocol"]=="rm.a5c.writer-reference-v1" and data["base"]==BASE
         and data["hosted_equivalence_claimed"] is False and data["installation_authorized"] is False,
         "REFERENCE_STATE")
    need(len(data["sources"])==16 and sum(len(s["entries"]) for s in data["sources"])==39,"REFERENCE_SCOPE")
    return data

def verify_local_sources():
    for p,h in PINS.items():
        need(blob(read(ACCESS/p))==h,"SOURCE_PIN")

def module(path,name):
    raw=read(ACCESS/path)
    need(blob(raw)==PINS[path],"SOURCE_PIN")
    m=types.ModuleType(name);m.__file__=str(ACCESS/path)
    exec(compile(raw,m.__file__,"exec"),m.__dict__)
    return m

def references(data):
    out=defaultdict(list)
    for source in data["sources"]:
        for e in source["entries"]:
            need(e["disposition"] in GUIDANCE and re.fullmatch("[0-9a-f]{64}",e["body_sha256"]) is not None,
                 "REFERENCE_FORMAT")
            out[tuple(e["identity"])].append({**e,"repository":source["repository"],"revision":source["revision"],
                                              "path":source["path"],"git_blob":source["git_blob"]})
    return out

# CI verifies the public source independently. The owner's offline runner
# relies on the exact reviewed manifest hash, no new checkouts or network.
FUNCTION=re.compile(r"^create (?:or replace )?function\s+((?:[a-z_]+\.)?[a-z_]+)\s*\(([\s\S]*?)\)\s*returns\s+([\s\S]*?)\bas\s+(\$[a-z_]*\$)",re.I|re.M)
def argument_types(args):
    if not args.strip():return ""
    out=[]
    for arg in args.split(","):
        plain=re.split(r"\s+default\s+",arg.strip(),maxsplit=1,flags=re.I)[0]
        parts=plain.split(None,1)
        need(len(parts)==2,"REFERENCE_ARGUMENT")
        t=parts[1].lower()
        out.append({"int":"integer","timestamptz":"timestamp with time zone"}.get(t,t))
    return ", ".join(out)

def verify_reference_checkouts(roots):
    data=manifest()
    revisions={s["repository"]:s["revision"] for s in data["sources"]}
    for repo,root in roots.items():
        h=subprocess.run(["git","rev-parse","HEAD"],cwd=root,capture_output=True,text=True,check=True).stdout.strip()
        need(h==revisions[repo],"REFERENCE_REVISION")
    for source in data["sources"]:
        raw=read(roots[source["repository"]]/source["path"])
        need(blob(raw)==source["git_blob"],"REFERENCE_SOURCE_PIN")
        text=raw.decode("utf-8")
        for entry in source["entries"]:
            k=tuple(entry["identity"])
            matches=[m for m in FUNCTION.finditer(text) if m[1] in (k[1],k[0]+"."+k[1])]
            need(len(matches)==1,"REFERENCE_FUNCTION")
            m=matches[0];start=m.end();end=text.find(m[4],start)
            attrs=" ".join(m[3].lower().split())
            need(end>start and sha(text[start:end].replace("\r",""))==entry["body_sha256"],"REFERENCE_BODY")
            need(" ".join(m[2].split())==entry["source_arguments"] and argument_types(m[2])==k[2],"REFERENCE_IDENTITY")
            need(("security definer" in attrs)==entry["definer"] and
                 re.search(r"\blanguage\s+"+entry["language"]+r"\b",attrs) is not None,"REFERENCE_METADATA")
    print("PASS: 16 source blobs, 39 exact body versions and full routine identities")

def disposition(r,lead,detail,known,replacements,access):
    k=identity(r);matched=[e for e in known.get(k,[]) if e["body_sha256"]==r["body_sha256"]
        and e["definer"] is r["definer"] and e["language"]==r.get("language") and r.get("owner")=="postgres"]
    effects=set((lead or {}).get("all_relation_effect_leads",[]))|set((detail or {}).get("writes",[]))
    dynamic=set((lead or {}).get("dynamic_ddl_sequence_leads",[]))|set((detail or {}).get("dynamic",[]))
    unresolved=(lead or {}).get("unbound_candidate_callees",[])
    if k in NEW_ROUTINES:
        state,priority,reason=GUIDANCE["hold-new-object-collision"]
    elif k in replacements:
        state,priority,reason="BOUND_EXACT_REPLACEMENT",2,"Exact retained before/after definitions, current fingerprint and original ACL bound to the prior private installer. Recheck actual transaction/caller cutover; no additional replacement inferred."
    elif matched:
        decisions={e["disposition"] for e in matched}
        need(len(decisions)==1,"REFERENCE_CONFLICT")
        state,priority,reason=GUIDANCE[decisions.pop()]
    elif known.get(k):
        state,priority,reason="HOLD_KNOWN_IDENTITY_BODY_DRIFT",0,"A known signature exists but the body, owner or callable metadata differs. Never substitute the public reference."
    elif not detail or not detail.get("body_rebound"):
        state,priority,reason="HOLD_EXACT_BODY_NOT_REBOUND",0,"No exact local body rebound; do not infer safety from an ACL, routine name, language or volatility."
    elif effects & (CORE|SUGGESTION):
        state,priority,reason="HOLD_PROTECTED_WRITE_EFFECT",0,"Review exact direct and nested effects on the protected or newly coupled records."
    elif dynamic or unresolved:
        state,priority,reason="HOLD_DYNAMIC_OR_UNBOUND_EFFECT",1,"Resolve dynamic statements, sequence/DDL, nested calls and trigger/default effects. A name match is not proof."
    else:
        state,priority,reason="REVIEW_PRESERVE_OTHER_OR_READ_PATH",3,"No protected write lead identified by the conservative scan. This is not a semantic read-only proof; preserve existing behavior and verify dependencies."
    # Even source matches do not discharge additional unknown effects.
    if state.startswith(("RETAIN_","PRESERVE_")) and (unresolved or effects & SUGGESTION):
        priority=min(priority,1)
        reason+=" Additional unresolved or suggestion effects remain in the private lead report."
    return {"identity":list(k),"definition_sha256":r["definition_sha256"],"body_sha256":r["body_sha256"],
            "owner":r["owner"],"definer":r["definer"],"acl":r["acl"],"effective_and_set_paths":access,
            "exact_body_rebound":bool(detail and detail.get("body_rebound")),
            "disposition":state,"priority":priority,"rationale":reason,"matching_source_versions":matched,
            "lead_report":lead,"direct_scan":detail,"requires_actual_freshness":True,
            "semantic_closure_verified":False,"execution_authorized":False}

def privilege_disposition(role,relation,priv,bound):
    if (role,relation,priv) in bound:
        return "BOUND_30_CELL_REMOVAL"
    if role not in BROWSER:
        return "REVIEW_PRIVILEGED_OR_INHERITED_PATH"
    if relation in SUGGESTION:
        return "HOLD_LEGACY_SUGGESTION_AUTHORITY"
    if relation=="weekly_focus_entries":
        return "HOLD_JOURNAL_AUTHORITY" if priv in DML|DDL else "PRESERVE_SIGNED_WF_READ"
    if priv in DDL or relation.endswith("_seq") and priv=="UPDATE":
        return "HOLD_UNBOUND_DDL_OR_SEQUENCE_AUTHORITY"
    if relation in {"roadmap_tasks","akatsuki_links","akatsuki_requests"} and priv in DML:
        return "BOUND_PROTECTED_ROW_FENCE_ONLY"
    if relation=="roadmap_study_sessions" and priv in DML:
        return "BOUND_SESSION_OWNER_GATE_ONLY"
    if relation=="akatsuki_cursors" and priv in DML:
        return "REVIEW_CURSOR_WRITE"
    if relation in REMINDER:
        return "PRESERVE_REMINDER_SCOPE_REVIEW"
    return "PRESERVE_OTHER_SCOPE_REVIEW"

def privilege_rows(old,cur,acl_changes):
    relations=indexed(old["relations"],lambda r:(r["schema"],r["name"]))
    current=indexed(cur["relations"],lambda r:(r["schema"],r["name"]))
    original=indexed(old["effective_relation_privileges"],lambda r:(r["role"],r["schema"],r["name"]))
    measured=indexed(cur["acl_cells"],lambda r:(r["role"],r["name"]))
    bound={(c["role"],c["relation"],c["privilege"]) for c in acl_changes}
    need(len(bound)==30,"BOUND_ACL_COUNT")
    out=[]
    for table in sorted(TARGETS):
        k=("public",table);before,now=relations.get(k),current.get(k)
        same_meta=bool(before and now and all(before.get(f)==now.get(f) for f in ("owner","kind","partition","rls","force_rls"))
           and sorted(before["acl"] or [])==sorted(now["acl"] or []) and (before["acl"] is None)==(now["acl"] is None))
        cells=[]
        for role in sorted(ACTORS):
            prior=original.get((role,*k));latest=measured.get((role,table))
            # The final captured effective matrix is deliberately bounded to
            # the earlier core. Do not turn absence into a denial.
            effective=set(latest["table_privileges"]+latest["sequence_privileges"]) if latest else None
            historical=set(prior["privileges"]) if prior else None
            current_writes=sorted(effective & (DML|DDL|{"USAGE"}) if effective is not None else set())
            if table.endswith("_seq") and effective is not None and "UPDATE" in effective:
                current_writes=sorted(set(current_writes)|{"UPDATE"})
            dispositions=[{"privilege":p,"disposition":privilege_disposition(role,table,p,bound)} for p in current_writes]
            cells.append({"role":role,"historical_effective":sorted(historical) if historical is not None else None,
                          "latest_effective":sorted(effective) if effective is not None else None,
                          "latest_matrix_missing":latest is None,"prior_cell":prior,"latest_cell":latest,
                          "dispositions":dispositions,"column_scope_requires_review":table in SUGGESTION|REMINDER|{"weekly_focus_entries"}})
        out.append({"relation":list(k),"before":before,"latest":now,"metadata_matched":same_meta,
                    "columns":[x for x in old["columns"] if (x["schema"],x["relation"])==k],
                    "latest_columns":[x for x in cur["columns"] if (x["schema"],x["relation"])==k],
                    "cells":cells,"disposition":"HOLD_MISSING_OR_DRIFTED_METADATA" if not same_meta else "REVIEW_EFFECTIVE_SCOPE",
                    "semantic_closure_verified":False})
    return out

def compile_plan(old,cur,authority,leads,details,defs,legacy,acl_changes,fks,refs):
    oldr=indexed(old["routines"],identity);newr=indexed(cur["routines"],identity)
    need(set(oldr)==set(newr),"ROUTINE_SCOPE_DRIFT")
    lead_by={tuple(x["identity"]):x for x in leads}
    need(len(lead_by)==68,"BROWSER_ROOT_SCOPE")
    known=references(refs)
    replacements={tuple(k) for k in oldr if sig(k) in {r["signature"] for r in legacy}}
    need(len(replacements)==4,"REPLACEMENT_SCOPE")
    comparisons=defaultdict(list)
    for v in authority["execution"]["comparisons"]:
        comparisons[tuple(v["identity"])].append(v)
    records=[]
    for k,r in sorted(newr.items()):
        access=comparisons[k]
        need({v["actor"] for v in access}==ACTORS and len(access)==len(ACTORS),"EXECUTION_MATRIX")
        effective=any(v["current_execute"] or v["after_set_acl_lead"] for v in access)
        # Include invokers, non-public definers and role-path leads, not only
        # the previous public browser SECURITY DEFINER roots.
        if effective or k in lead_by or k in replacements or k in NEW_ROUTINES:
            item=disposition(r,lead_by.get(k),details.get(k),known,replacements,access)
            item["browser_definer_root"]=k in lead_by
            item["exact_definition"]=defs.get(k)
            records.append(item)
    need(sum(x["browser_definer_root"] for x in records)==68,"ROOT_RECORD_SCOPE")
    records.sort(key=lambda x:(x["priority"],not x["browser_definer_root"],x["identity"]))
    return {"protocol":"rm.a5c.private-writer-dispositions.v1","status":"HOLD","base_revision":BASE,
            "reference_manifest_sha256":REF_PIN,"reviewed_prior_replacements":legacy,"reviewed_prior_acl_changes":acl_changes,
            "inbound_fk_beforeimages":fks,"routine_dispositions":records,"relation_dispositions":privilege_rows(old,cur,acl_changes),
            "required_decisions":GLOBAL_GATES,"authority_evidence":authority,"old_capture_reused":True,
            "private_semantic_writer_closure_verified":False,"installed_writer_closure_verified":False,
            "production_qualified":False,"installation_authorized":False,"activation_authorized":False,
            "database_connected":False,"sql_executed":False,"backup_recaptured":False}

def report(plan):
    def esc(x):return html.escape(str(x))
    def pre(x):return "<pre>"+esc(json.dumps(x,indent=2,ensure_ascii=False))+"</pre>"
    out=["<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>",
         "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none';style-src 'unsafe-inline'\">",
         "<title>PRIVATE Roadmap writer decisions</title><style>body{font:15px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eee;color:#222;padding:.8rem}article,details{border-bottom:1px solid #999;padding:.6rem 0}summary{cursor:pointer;font-weight:600}small{font-weight:normal}</style>",
         "<h1>Private writer disposition review — HOLD</h1><p>Exact retained evidence, candidate dispositions only. No installation authorization. Do not upload this page or the JSON packet.</p>",
         "<h2>Priority decisions</h2>"]
    for g in sorted(plan["required_decisions"],key=lambda x:(x["priority"],x["id"])):
        out.append("<article><strong>"+esc(g["id"]+" — "+g["decision"])+"</strong><p>"+esc(g["action"])+"</p></article>")
    out.append("<h2>Routine disposition queue</h2>")
    for r in plan["routine_dispositions"]:
        title=str(r["priority"])+" · "+sig(tuple(r["identity"]))+" · "+r["disposition"]
        view={k:v for k,v in r.items() if k!="exact_definition"}
        out.append("<details><summary>"+esc(title)+"</summary><p>"+esc(r["rationale"])+"</p>"+pre(view)+
                   ("<h4>Retained exact definition</h4><pre>"+esc(r["exact_definition"])+"</pre>" if r["exact_definition"] else "<p>Exact definition bytes not rebound in retained evidence.</p>")+"</details>")
    out.append("<h2>Direct relation and sequence authority</h2><p>Missing matrix cells are unknown, not denied. The earlier 30 bound removals are unchanged.</p>")
    for r in plan["relation_dispositions"]:
        out.append("<details><summary>"+esc(".".join(r["relation"])+" — "+r["disposition"])+"</summary>"+pre(r)+"</details>")
    out.append("<h2>Retained four replacements and 30 grant cells</h2>"+pre(plan["reviewed_prior_replacements"])+pre(plan["reviewed_prior_acl_changes"])+"</html>")
    return "".join(out)

def summary(plan):
    routines=plan["routine_dispositions"]
    return {"status":"HOLD_PRIVATE_WRITER_DISPOSITIONS_PREPARED","browser_definer_roots":sum(r["browser_definer_root"] for r in routines),
            "observed_callable_or_reviewed_paths":len(routines),"disposition_counts":dict(sorted(Counter(r["disposition"] for r in routines).items())),
            "root_disposition_counts":dict(sorted(Counter(r["disposition"] for r in routines if r["browser_definer_root"]).items())),
            "exact_reference_matches":sum(bool(r["matching_source_versions"]) for r in routines),
            "bound_replacements":len(plan["reviewed_prior_replacements"]),"bound_privilege_removals":len(plan["reviewed_prior_acl_changes"]),
            "missing_effective_cells":sum(c["latest_matrix_missing"] for r in plan["relation_dispositions"] for c in r["cells"]),
            "metadata_missing_or_drifted_relations":sum(not r["metadata_matched"] for r in plan["relation_dispositions"]),
            "required_decision_groups":len(plan["required_decisions"]),"private_semantic_writer_closure_verified":False,
            "installation_authorized":False,"activation_authorized":False,"production_changes":False,
            "database_connected":False,"sql_executed":False,"backup_recaptured":False}

def private_main():
    os.umask(0o077)
    verify_local_sources();refs=manifest()
    assembly=module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py","rm_disposition_assembly")
    authority=module("minimum-closure/Roadmap_RM_A5C_final_authority.py","rm_disposition_authority")
    integrated=module("minimum-closure/Roadmap_RM_A5C_integrated_candidate.py","rm_disposition_integrated")
    root,old,worksheet,drafts,reviews,cd=assembly.load_evidence()
    retained,current=authority.load()
    need(old==retained and root==authority.ROOT and cd==authority.ASSEMBLY.parent,"PRIVATE_EVIDENCE_IDENTITY")
    bound=authority.bind(retained,current)
    raw=read(authority.ASSEMBLY/"assembly-components-PRIVATE.json")
    need(sha(raw)==ASSEMBLY_PIN,"ASSEMBLY_PIN")
    packet=strict_json(raw)
    need(packet["protocol"]=="rm.a5c.consolidated-assembly-review.v1" and packet["status"]=="HOLD" and
         packet["retained_pins"]==assembly.PINS and packet["executable_sql_emitted"] is False,"ASSEMBLY_STATE")
    need(sha(read(authority.ASSEMBLY/DRAFT_DIR/"final-draft-PRIVATE.json"))==FINAL_DRAFT_PIN,"FINAL_DRAFT_PIN")
    legacy=integrated.bind_legacy(packet,old,current,assembly,drafts[0])
    _,_,acl=integrated.bind_acl(packet,old,current,assembly)
    fks=integrated.bind_fk(old,current,assembly)
    _,defs,details,leads,roots,wanted,_,_=assembly.review(old,worksheet,reviews)
    need(len(roots)==68 and len(wanted)==85,"RETAINED_SCOPE")
    plan=compile_plan(old,current,bound,leads,details,defs,legacy,acl,fks,refs)
    out=Path(tempfile.mkdtemp(prefix="writer-dispositions-",dir=authority.ASSEMBLY))
    payload=(json.dumps(plan,ensure_ascii=False,indent=2,sort_keys=True)+"\n").encode()
    for name,value in (("dispositions-PRIVATE.json",payload),("decision-queue-PRIVATE.html",report(plan).encode())):
        with (out/name).open("xb") as f:f.write(value)
    result=summary(plan);result["private_dispositions_sha256"]=sha(payload)
    # The previous approved source-only phase prepared this exact offline
    # composer. Run once now to bind actual local bytes, not to execute SQL.
    child=subprocess.run(["node",str(ACCESS/"private-package-successor/local.mjs")],cwd=ACCESS.parent,
                         capture_output=True,text=True,timeout=120)
    marker="=== SHAREABLE SUMMARY ONLY ==="
    package=None
    if child.returncode==0 and child.stdout.count(marker)==1:
        package=strict_json(child.stdout.split(marker)[1].strip())
        need(package["status"]=="HOLD_APP_CONTRACT_SUCCESSOR_PREPARED" and package["prior_draft_verified"] is True and
             all(package[x] is False for x in ("database_connected","sql_executed","installation_authorized","activation_authorized","production_changes")),
             "SUCCESSOR_SUMMARY_STATE")
    result["private_successor_prepared"]=package is not None
    result["private_successor_summary"]=package
    if package is None:result["status"]="HOLD_WRITER_DISPOSITIONS_PREPARED_SUCCESSOR_BINDING_STOPPED"
    print("Private decision queue (keep local):",out/"decision-queue-PRIVATE.html")
    print("=== SHAREABLE SUMMARY ONLY ===")
    print(json.dumps(result,indent=2,sort_keys=True))
    if package is None:sys.exit(1)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--verify-references",action="store_true")
    ap.add_argument("--commonplace-root",type=Path)
    ap.add_argument("--akatsuki-root",type=Path)
    args=ap.parse_args()
    if args.verify_references:
        need(args.commonplace_root and args.akatsuki_root,"REFERENCE_CHECKOUTS")
        verify_local_sources()
        verify_reference_checkouts({"Commonplace":args.commonplace_root.resolve(),"Akatsuki":args.akatsuki_root.resolve()})
    else:
        need(not args.commonplace_root and not args.akatsuki_root,"ARGUMENTS")
        private_main()

if __name__=="__main__":
    try:main()
    except Exception as e:
        # Never emit raw exceptions from private definitions, paths or subprocess.
        print(json.dumps({"status":"HOLD_PRIVATE_WRITER_REVIEW_STOPPED",
              "reason":str(e) if isinstance(e,Hold) and re.fullmatch("[A-Z0-9_]+",str(e)) else "PRIVATE_INPUT_OR_BINDING_HOLD",
              "database_connected":False,"installation_authorized":False,"activation_authorized":False}))
        sys.exit(1)
