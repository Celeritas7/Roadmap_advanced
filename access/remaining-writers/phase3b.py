#!/usr/bin/env python3
"""Phase 3B1: offline expanded authority and writer-lead inventory.

No database client, executable migration, or approval. A lead is not proof
of a write, and absence of a lead is never proof of containment.
"""
import argparse
from collections import Counter, defaultdict, deque
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import phase3a as a
import resolve as r

HERE=Path(__file__).resolve().parent
BASE="7cd1247e038bf108d46bbdbbbdf3268d689a9f38"
ACTORS=r.ACTORS
BROWSER={"anon","authenticated"}
PROTECTED={"roadmap_tasks","roadmap_study_sessions","akatsuki_links","akatsuki_requests",
           "akatsuki_cursors","akatsuki_seq","weekly_focus_entries","roadmap_suggestions",
           "roadmap_suggestion_answers","roadmap_suggestion_answers_id_seq"}
DML={"INSERT","UPDATE","DELETE","TRUNCATE","TRIGGER","REFERENCES","MAINTAIN"}
CANDIDATES={("authenticated",t,p) for t in ("roadmap_suggestions","roadmap_suggestion_answers")
            for p in ("TRUNCATE","TRIGGER","REFERENCES","MAINTAIN")}|{
            (actor,"roadmap_suggestion_answers_id_seq","UPDATE") for actor in BROWSER}
CODES={"TRUNCATE":"D","TRIGGER":"t","REFERENCES":"x","MAINTAIN":"m","UPDATE":"w"}
def normalized(value):
    return json.loads(json.dumps(value))
def routine_node(k): return ("routine",*k)
def relation_node(k): return ("relation",*k)
def role_inventory(fresh,roles,paths,authority):
    rows=[];root_keys=set()
    for item in fresh["routines"]:
        k=r.ident(item)
        r.need(item["owner"] in roles,"PHASE3B_UNKNOWN_ROUTINE_OWNER")
        observed=item["execute_roles"]
        r.need(isinstance(observed,list) and len(observed)==len(set(observed))
               and set(observed)<=ACTORS,"PHASE3B_EXECUTE_SCOPE")
        cells=([(None,item["owner"],False),(item["owner"],item["owner"],False)]
               if item["acl"] is None else authority.function_cells(item["acl"],roles))
        grantees={g for g,_,_ in cells}
        access=[]
        for actor in sorted(ACTORS):
            p=paths["explicit_paths"][actor]
            initial=set(p["initial_inherit"]); after=set(p["inherit_after_set"])
            model_initial=roles[actor]["superuser"] or None in grantees or bool(grantees&initial)
            after_set=None in grantees or bool(grantees&after) or any(roles[x]["superuser"] for x in after)
            owner_lead=item["owner"] in after or item["owner"] in p["admin_leads"] or roles[actor]["superuser"]
            discrepancy=model_initial!=(actor in observed)
            if actor in observed or after_set or owner_lead or discrepancy:
                root_keys.add(k)
            access.append({"actor":actor,"observed_execute":actor in observed,
                           "explicit_initial_acl_model":model_initial,"after_set_acl_lead":after_set,
                           "owner_or_admin_lead":owner_lead,"model_discrepancy":discrepancy,
                           "schema_usage_and_api_exposure_proven":False})
        rows.append({"identity":k,"body_sha256":item["body_sha256"],
                     "definition_sha256":item["definition_sha256"],"owner":item["owner"],
                     "definer":item["definer"],"acl_cells":cells,"access":access,
                     "definition_provenance":item["definition_provenance"],
                     "semantic_closure_verified":False})
    return rows,root_keys

def acl_cells(raw,roles,authority,codes):
    if raw is None: return None
    r.need(isinstance(raw,list),"PHASE3B_ACL_ARRAY")
    pattern=re.compile(r"(?P<grantee>"+authority.ID+r"|)=(?P<priv>["+codes+r"*]+)/(?P<grantor>"+authority.ID+r")")
    out=[]
    for entry in raw:
        m=pattern.fullmatch(entry) if isinstance(entry,str) else None
        r.need(m is not None,"PHASE3B_ACL_FORMAT")
        g=authority.identifier(m["grantee"]) if m["grantee"] else None
        by=authority.identifier(m["grantor"])
        parts=re.findall("["+codes+r"]\*?",m["priv"])
        r.need(by in roles and (g is None or g in roles) and "".join(parts)==m["priv"]
               and len({x[0] for x in parts})==len(parts),"PHASE3B_ACL_ITEM")
        for x in parts:
            r.need(not (g is None and x.endswith("*")),"PHASE3B_PUBLIC_GRANT_OPTION")
            out.append((g,x[0],by,x.endswith("*")))
    r.need(len({(g,c,by) for g,c,by,_ in out})==len(out),"PHASE3B_ACL_DUPLICATE")
    return out

def review_candidates(fresh,prior,findings,roles,paths,authority):
    before={(x["role"],x["relation"],x["privilege"]) for x in prior["reviewed_prior_acl_changes"]}
    r.need(len(before)==30 and not before&CANDIDATES,"PHASE3B_PRIOR_ACL_SCOPE")
    candidates={tuple(x) for x in findings["candidate_additional_scoped_removals"]}
    r.need(candidates==CANDIDATES,"PHASE3B_CANDIDATE_SCOPE")
    rels=r.index(fresh["relations"],r.key_rel)
    cells=r.index(fresh["acl_cells"],lambda x:(x["role"],x["name"]))
    out=[]
    for actor,table,priv in sorted(candidates):
        rel=rels[("public",table)];observed=cells[(actor,table)]
        sequence=table.endswith("_seq")
        r.need(rel["kind"]==("S" if sequence else "r") and rel["owner"]=="postgres"
               and not rel["partition"] and observed["owner"]==rel["owner"]
               and priv in observed["sequence_privileges" if sequence else "table_privileges"],
               "PHASE3B_CANDIDATE_METADATA")
        code=CODES[priv]
        parsed=acl_cells(rel["acl"],roles,authority,"rwU" if sequence else "arwdDxtm")
        exact=(actor,code,"postgres",False)
        direct=[x for x in (parsed or []) if x[:2]==(actor,code)]
        p=paths["explicit_paths"][actor]
        after_set=set(p["inherit_after_set"])
        residual=[x for x in (parsed or []) if x[1]==code and x!=exact
                  and (x[0] is None or x[0] in after_set)]
        column_residual=[]
        if priv=="REFERENCES":
            for c in fresh["columns"]:
                if c["relation"]!=table or c["dropped"]:continue
                for g,pc,by,grantable in acl_cells(c["acl"],roles,authority,"arwx") or []:
                    if pc==code and (g is None or g in after_set):
                        column_residual.append({"column":c["name"],"grantee":g,"grantor":by,"grantable":grantable})
        ownership=observed["can_set_owner"] or observed["inherits_owner"] or observed["member_of_owner"] or \
                  rel["owner"] in after_set or rel["owner"] in p["admin_leads"] or roles[actor]["superuser"]
        seq_links=[x for x in fresh["sequence_links"] if x["sequence"]==table]
        sequence_bound=not sequence or (len(seq_links)==1 and seq_links[0]["target_schema"]=="public"
                           and seq_links[0]["target_relation"]=="roadmap_suggestion_answers" and seq_links[0]["target_column"]=="id"
                           and seq_links[0]["deptype"] in {"a","i"})
        flags=[]
        if direct!=[exact]:flags.append("DIRECT_EXACT_NON_GRANTABLE_CELL_NOT_BOUND")
        if residual:flags.append("PUBLIC_OR_INHERITED_RESIDUAL")
        if column_residual:flags.append("COLUMN_REFERENCES_RESIDUAL")
        if ownership:flags.append("OWNER_OR_ADMIN_PATH")
        if observed["schema_create"]:flags.append("SCHEMA_CREATE_PATH_REVIEW")
        if not sequence_bound:flags.append("SEQUENCE_DEPENDENCY_NOT_BOUND")
        if parsed is None:flags.append("NULL_ACL_DEFAULT_REVIEW")
        # These are descriptors, not executable SQL. Even an exact before-image
        # does not establish grant-dependency closure or post-revoke privileges.
        out.append({"role":actor,"relation":table,"privilege":priv,
                    "status":"HOLD_PATH_REVIEW" if flags else "HOLD_EXACT_DIRECT_CELL_REHEARSAL",
                    "review_flags":flags,"raw_relation_acl_before":rel["acl"],
                    "observed_effective_before":observed,"direct_cells":direct,
                    "candidate_remove_cell":exact if direct==[exact] else None,
                    "candidate_restore_cell":exact if direct==[exact] else None,
                    "residual_acl_leads":residual,"column_acl_leads":column_residual,"sequence_links":seq_links,
                    "column_grant_dependency_verified":False,"post_revoke_effective_verified":False,
                    "grant_dependency_verified":False,"execution_authorized":False})
    return out

def build_graph(old,fresh,source,assembly):
    routines=r.index(fresh["routines"],r.ident)
    current_rel=r.index(fresh["relations"],r.key_rel)
    historical_rel=r.index(old["relations"],r.key_rel)
    all_rel=set(current_rel)|set(historical_rel)
    rel_by_name=defaultdict(set);routine_by_name=defaultdict(set)
    for k in all_rel:rel_by_name[k[1].lower()].add(k)
    for k in routines:routine_by_name[k[1].lower()].add(k)
    edges=defaultdict(set);gaps=defaultdict(set);dynamic=defaultdict(set);provenance={}
    # Conservative lexical lead scan, retaining ambiguity across overloads
    # and schemas. Never use an exact source body as canonical hosted DDL.
    def scan(node,body):
        writes,calls,dyn=assembly.scan(body,set(rel_by_name),set(routine_by_name))
        for t in writes:
            edges[node].update(relation_node(k) for k in rel_by_name[t])
        for name in calls:edges[node].update(routine_node(k) for k in routine_by_name[name])
        dynamic[node].update(dyn)
    for k,row in routines.items():
        n=routine_node(k);edges[n];d=row.get("exact_definition")
        if d is not None:
            r.need(r.sha(d)==row["definition_sha256"],"PHASE3B_CANONICAL_DIGEST")
            parts=assembly.body_parts(d)
            r.need(parts is not None and r.sha(parts[1].replace("\r",""))==row["body_sha256"],
                   "PHASE3B_CANONICAL_BODY")
            provenance[n]=row["definition_provenance"];scan(n,parts[1])
        elif k in source:
            b=source[k]["body"]
            r.need(r.sha(b.replace("\r",""))==row["body_sha256"],"PHASE3B_SOURCE_BODY")
            provenance[n]="source_only";scan(n,b);gaps[n].add("CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND")
        else:
            provenance[n]="unbound";gaps[n].add("EXACT_BODY_NOT_BOUND")
        if row.get("extension") is not None or row["language"] not in {"sql","plpgsql"}:
            gaps[n].add("EXTENSION_OR_OPAQUE_LANGUAGE")
        if row["definer"]:gaps[n].add("DEFINER_CALLER_AND_CONFIG_REVIEW")
    for k in all_rel:
        n=relation_node(k);edges[n]
        if k not in current_rel:gaps[n].add("RELATION_OUTSIDE_FRESH_TARGET_SCOPE")
    def node_for(x):
        return relation_node((x["schema"],x["relation"]))
    for t in fresh["triggers"]:
        n=node_for(t);k=(t["function_schema"],t["function_name"],t["function_types"])
        if k in routines and routines[k]["body_sha256"]==t["function_body_sha256"]:
            edges[n].add(routine_node(k))
        else:gaps[n].add("TRIGGER_BODY_NOT_BOUND:"+t["name"])
        gaps[n].add("TRIGGER_EVENT_AND_WHEN_REVIEW:"+t["name"])
    for fk in fresh["foreign_keys"]:
        if fk["delete_action"] in {"c","n","d"} or fk["update_action"] in {"c","n","d"}:
            parent=relation_node((fk["target_schema"],fk["target_relation"]))
            child=node_for(fk);edges[parent].add(child)
            for n in (parent,child):
                if n[1:] not in current_rel:gaps[n].add("RELATION_OUTSIDE_FRESH_TARGET_SCOPE")
    # Rules/default expressions were captured as hashes only in #97; reuse a
    # retained expression only when the exact bytes match that fresh hash.
    old_rules=r.index(old["rules"],r.key_child);old_cols=r.index(old["columns"],r.key_child)
    for rule in fresh["rules"]:
        n=node_for(rule);p=old_rules.get(r.key_child(rule),{}).get("definition")
        if isinstance(p,str) and r.sha(p)==rule["definition_sha256"]:scan(n,p)
        else:gaps[n].add("RULE_EXACT_TEXT_NOT_BOUND:"+rule["name"])
    for c in fresh["columns"]:
        n=node_for(c)
        if c["default_sha256"] is not None:
            p=old_cols.get(r.key_child(c),{}).get("default_expression")
            if isinstance(p,str) and r.sha(p)==c["default_sha256"]:scan(n,p)
            else:gaps[n].add("DEFAULT_EXACT_TEXT_NOT_BOUND:"+c["name"])
        if c["generated"]:gaps[n].add("GENERATED_COLUMN_EFFECT_REVIEW:"+c["name"])
    for policy in fresh["policies"]:
        n=node_for(policy)
        for field,hash_field in (("using_expression","using_sha256"),("check_expression","check_sha256")):
            expression=policy[field];digest=policy[hash_field]
            r.need((expression is None and digest is None) or
                   (isinstance(expression,str) and r.sha(expression)==digest),"PHASE3B_POLICY_DIGEST")
            if expression is not None:scan(n,expression)
    # Every directly writable relation is an independent entry path. Column
    # grants must not disappear just because table-level UPDATE is absent.
    direct=defaultdict(set)
    for c in fresh["acl_cells"]:
        n=relation_node(("public",c["name"]))
        for p in set(c["table_privileges"])&DML|set(c["sequence_privileges"])&{"USAGE","UPDATE"}:
            direct[n].add((c["role"],p,None))
        if c["can_set_owner"] or c["inherits_owner"] or c["schema_create"]:
            direct[n].add((c["role"],"OWNER_OR_SCHEMA_LEAD",None))
    for c in fresh["column_cells"]:
        for p in set(c["privileges"])&{"INSERT","UPDATE","REFERENCES"}:
            direct[relation_node(("public",c["relation"]))].add((c["role"],p,c["name"]))
    return edges,gaps,dynamic,provenance,direct

def reachable(root,edges,gaps,dynamic):
    queue=deque([root]);seen=set();hold=set();markers=set()
    while queue:
        n=queue.popleft()
        if n in seen:continue
        seen.add(n)
        hold.update((n,why) for why in gaps.get(n,()))
        markers.update((n,why) for why in dynamic.get(n,()))
        queue.extend(edges.get(n,())-seen if isinstance(edges.get(n,()),set) else edges.get(n,()))
    return {"root":root,"reachable_node_count":len(seen),
            "protected_relation_leads":sorted(n for n in seen if n[0]=="relation" and n[1]=="public" and n[2] in PROTECTED),
            "unbound_or_review_lead_count":len(hold),"dynamic_lead_count":len(markers),
            "review_nodes":sorted({n for n,_ in hold}),"dynamic_nodes":sorted({n for n,_ in markers}),
            "semantic_closure_verified":False}

def run(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--capture-dir",required=True,type=Path)
    for key in ("capture","transport","decisions"):p.add_argument("--"+key+"-sha256",required=True)
    p.add_argument("--commonplace-root",type=Path);p.add_argument("--akatsuki-root",type=Path)
    p.add_argument("--overlay",type=Path);p.add_argument("--overlay-sha256")
    args=p.parse_args(argv);os.umask(0o077)
    root=HERE.parent.parent
    rev=subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip()
    r.need(subprocess.run(["git","merge-base","--is-ancestor",BASE,rev],cwd=root).returncode==0
           and not subprocess.check_output(["git","status","--porcelain","--untracked-files=no"],cwd=root,text=True).strip(),
           "PHASE3B_CHECKOUT_HOLD")
    review=r.local_review()
    authority=review.module("minimum-closure/Roadmap_RM_A5C_final_authority.py","phase3b_authority")
    assembly=review.module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py","phase3b_assembly")
    old,cur=authority.load();authority.bind(old,cur)
    cap=args.capture_dir.expanduser().absolute()
    r.need(cap.parent==authority.ASSEMBLY and cap.name.startswith("remaining-writers-"),"PHASE3B_CAPTURE_PATH")
    fresh=a.pinned(cap/"capture-PRIVATE.json",args.capture_sha256)
    transport=a.pinned(cap/"transport-PRIVATE.json",args.transport_sha256)
    report=a.pinned(cap/"remaining-decisions-PRIVATE.json",args.decisions_sha256)
    r.need(report["protocol"]=="rm.a5c.remaining-writers.v1" and report["status"]=="HOLD"
           and report["private_semantic_writer_closure_verified"] is False
           and report["capture_sha256"]==args.capture_sha256 and report["transport_sha256"]==args.transport_sha256
           and report["transport"]==transport and transport["capture_sha256"]==args.capture_sha256
           and transport["backend_tls"] is fresh["connection"]["tls"]
           and r.connection_ok(fresh["connection"],transport["proof"],transport["pooler_hop_explicitly_accepted"]),
           "PHASE3B_CAPTURE_ATTESTATION")
    if args.overlay is None and args.overlay_sha256 is None:
        r.need(args.commonplace_root is not None and args.akatsuki_root is not None,"PHASE3B_SOURCE_ROOTS")
        op,op_pin=a.main(["--capture-dir",str(cap),"--capture-sha256",args.capture_sha256,
            "--transport-sha256",args.transport_sha256,"--decisions-sha256",args.decisions_sha256,
            "--commonplace-root",str(args.commonplace_root),"--akatsuki-root",str(args.akatsuki_root)])
    else:
        r.need(args.overlay is not None and args.overlay_sha256 and args.commonplace_root is None and args.akatsuki_root is None,
               "PHASE3B_OVERLAY_ARGUMENTS")
        op=args.overlay.expanduser().absolute();op_pin=args.overlay_sha256
    r.need(op.name=="successor-overlay-PRIVATE.json" and op.parent.parent==authority.ASSEMBLY
           and op.parent.name.startswith("phase3a-successor-"),"PHASE3B_OVERLAY_PATH")
    overlay=a.pinned(op,op_pin)
    r.need(overlay["protocol"]=="rm.a5c.cross-app-successor-overlay.v1" and overlay["status"]=="HOLD_PHASE3B_REQUIRED"
           and overlay["capture_sha256"]==args.capture_sha256 and overlay["transport_sha256"]==args.transport_sha256
           and overlay["decisions_sha256"]==args.decisions_sha256
           and all(overlay[k] is False for k in ("transitive_dependency_closure_verified","private_semantic_writer_closure_verified",
                "old_authority_recomputed","database_connected","hosted_writes","installation_authorized","activation_authorized"))
           and overlay["prior_dispositions_sha256"]==report["prior_dispositions_sha256"]
           and overlay["prior_successor_sha256"]==report["prior_successor_sha256"],"PHASE3B_OVERLAY_STATE")
    prior=r.find_pinned(authority.ASSEMBLY.glob("writer-dispositions-*/dispositions-PRIVATE.json"),report["prior_dispositions_sha256"])
    successor=r.find_pinned((authority.ASSEMBLY/review.DRAFT_DIR).glob("app-contract-successor-*/successor-PRIVATE.json"),report["prior_successor_sha256"])
    r.need(prior["protocol"]=="rm.a5c.private-writer-dispositions.v1" and prior["status"]=="HOLD"
           and len(prior["routine_dispositions"])==524 and sum(x["browser_definer_root"] for x in prior["routine_dispositions"])==68
           and len(prior["reviewed_prior_replacements"])==4 and len(prior["reviewed_prior_acl_changes"])==30
           and all(prior[k] is False for k in ("private_semantic_writer_closure_verified","installation_authorized","activation_authorized"))
           and successor["protocol"]=="rm.a5c.private-package-successor.v1" and successor["status"]=="HOLD"
           and successor["entryRefusalRetained"] is True and successor["emptyStateInverseOnly"] is True
           and r.sha(successor["forward_review"])==successor["forward"] and r.sha(successor["inverse_review"])==successor["inverse"]
           and all(successor[k] is False for k in ("private_semantic_writer_closure_verified","installation_authorized","activation_authorized","sql_executed","database_connected")),
           "PHASE3B_PRIOR_PACKET_STATE")
    manifest=a.manifest()
    r.need(overlay["source_manifest_sha256"]==r.sha(r.read(HERE/"phase3a-sources.json")),"PHASE3B_MANIFEST_PIN")
    source=a.verify_proof(manifest,overlay["source_proof"])
    targets=review.TARGETS|{"akatsuki_broadcast_rules"}
    drift=r.freshness(cur,fresh,targets)
    r.need(drift==report["freshness"] and drift["routines"]==overlay["routine_drift"]
           and all(r.drift_count(v)==0 for k,v in drift.items() if k!="routines")
           and a.check_routine_drift(cur,fresh,manifest)==drift["routines"],"PHASE3B_DRIFT")
    findings=r.relation_findings(fresh,cur["acl_cells"],targets)
    r.need(normalized(findings)==report["relation_findings"]==overlay["relation_findings"]
           and normalized(r.reference_decisions(fresh))==report["supplemental_references"]
           and all(x["matched"] for x in report["supplemental_references"])
           and findings["reminder_view_metadata_matches"],"PHASE3B_MATRIX_HOLD")
    rows,counts=a.bind_definitions(old,cur,fresh,prior,source,assembly.body_parts)
    catalog=dict(fresh,routines=rows)
    r.need(catalog==overlay["catalog_overlay"] and counts==overlay["definition_counts"],"PHASE3B_OVERLAY_CONTENT")
    roles,paths=authority.role_binding(cur,fresh)
    routine_rows,root_keys=role_inventory(catalog,roles,paths,authority)
    candidates=review_candidates(catalog,prior,findings,roles,paths,authority)
    edges,gaps,dyn,provenance,direct=build_graph(old,catalog,source,assembly)
    roots={routine_node(k) for k in root_keys}|set(direct)
    # Include known target triggers even when they cannot be called directly.
    roots.update(relation_node(("public",t)) for t in targets)
    summaries=[reachable(n,edges,gaps,dyn) for n in sorted(roots)]
    graph=[{"node":n,"edges":sorted(edges.get(n,())),"gaps":sorted(gaps.get(n,())),
            "dynamic":sorted(dyn.get(n,())),"definition_provenance":provenance.get(n),
            "direct_authority":[list(v) for v in sorted(direct.get(n,()),key=lambda v:(v[0],v[1],v[2] or ""))]}
           for n in sorted(set(edges)|set(gaps)|set(dyn)|set(direct))]
    gates=["HOLD_WF_SERVER_VALIDATED_JOURNAL_TRANSITION","HOLD_SUGGESTION_SCOPED_LEGACY_WRITERS",
           "HOLD_EXACT_GRANT_DEPENDENCIES_AND_DISPOSABLE_INVERSE",
           "HOLD_CANONICAL_CONFIG_AND_UNKNOWN_ROUTINE_EFFECTS",
           "HOLD_UNMEASURED_RELATION_CONSTRAINT_INDEX_VIEW_RULE_DEFAULT_EFFECTS",
           "HOLD_ACTUAL_API_EXPOSURE_AND_DEPLOYED_OFFLINE_CALLERS","HOLD_FINAL_SIGNED_CROSS_APP_AND_FRESHNESS"]
    result={"protocol":"rm.a5c.expanded-writer-review.v1","status":"HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED",
            "overlay_sha256":op_pin,"capture_sha256":args.capture_sha256,"prior_dispositions_sha256":report["prior_dispositions_sha256"],
            "prior_successor_sha256":report["prior_successor_sha256"],"source_revision":rev,
            "historical_review_counts":{"routine_dispositions":524,"browser_definer_roots":68,"replacements":4,"acl_changes":30},
            "expanded_authority_paths":paths,"expanded_routines":routine_rows,"graph":graph,"root_leads":summaries,
            "candidate_privilege_reviews":candidates,"definition_counts":counts,"gates":gates,
            "graph_is_lexical_not_semantic":True,"private_semantic_writer_closure_verified":False,
            "database_connected":False,"hosted_writes":False,"installation_authorized":False,"activation_authorized":False}
    raw=(json.dumps(result,sort_keys=True,ensure_ascii=False,separators=(",",":"))+"\n").encode()
    r.need(len(raw)<=r.CAP,"PHASE3B_REVIEW_CAP")
    out=Path(tempfile.mkdtemp(prefix="phase3b-expanded-",dir=authority.ASSEMBLY))
    r.write(out/"expanded-review-PRIVATE.json",raw)
    print("Private expanded review (keep local):",out)
    print(json.dumps({"status":result["status"],"review_sha256":r.sha(raw),"overlay_sha256":op_pin,
            "expanded_routines":len(routine_rows),"authority_combinations":len(routine_rows)*len(ACTORS),
            "review_roots":len(summaries),"roots_with_protected_leads":sum(bool(x["protected_relation_leads"]) for x in summaries),
            "roots_with_unbound_or_review_leads":sum(bool(x["unbound_or_review_lead_count"]) for x in summaries),
            "definition_counts":counts,"candidate_privileges":len(candidates),
            "candidate_status_counts":dict(Counter(x["status"] for x in candidates)),
            "candidate_flag_counts":dict(Counter(flag for x in candidates for flag in x["review_flags"])),
            "relation_cells":findings["measured_cells"],"column_cells":findings["measured_column_cells"],
            "database_connected":False,"hosted_writes":False,"installation_authorized":False,"activation_authorized":False,
            "private_semantic_writer_closure_verified":False},indent=2))

if __name__=="__main__":
    try:run()
    except Exception as exc:
        reason=str(exc) if re.fullmatch(r"[A-Z0-9_]+",str(exc)) else "PHASE3B_PRIVATE_INPUT_HOLD"
        print(json.dumps({"status":"HOLD_PHASE3B_STOPPED","reason":reason,"database_connected":False,
                          "hosted_writes":False,"installation_authorized":False,"activation_authorized":False}))
        sys.exit(1)
