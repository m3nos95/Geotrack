#!/bin/bash
# RLS + lock test for 20261214_r18_eval_checklists.sql on scratch Postgres
P="psql -h /tmp/pg -p 5544 -U postgres -d r18cl -At -q"
AD=00000000-0000-0000-0000-0000000000ad; EV=00000000-0000-0000-0000-0000000000e1; T=00000000-0000-0000-0000-0000000000f1; O=00000000-0000-0000-0000-0000000000f2; C=00000000-0000-0000-0000-0000000000c1; PM=00000000-0000-0000-0000-0000000000b1
$P <<SQL
delete from r18_evaluation_audit; 
alter table r18_evaluations disable trigger user; delete from r18_evaluations; alter table r18_evaluations enable trigger user;
alter table r18_checklist_templates disable trigger user; delete from r18_checklist_templates; delete from r18_inhouse_methods; delete from r18_catalog_sync_log; delete from r18_test_methods where code='R-28'; alter table r18_checklist_templates enable trigger user;
delete from st_user_profiles;
insert into st_user_profiles(auth_user_id, app_user_id, display_name, role, can_approve_reports) values
 ('$AD','u-admin','Aaron W','admin',false), ('$EV','u-eval','Pat Evaluator','lab',true),
 ('$T','u-tech','Terry Tech','field',false), ('$O','u-other','Olive Other','field',false),
 ('$C','u-ccrl','Cee Assessor','ccrl',false), ('$PM','u-pm','Pam PM','pm',false);
SQL
as() { $P -v ON_ERROR_STOP=0 2>&1 <<EOS | sed 's/^psql:<stdin>:[0-9]*: //' | grep -v '^$'
set role authenticated; select set_config('request.jwt.claims','{"sub":"$1"}',false) \gset
$2
EOS
}
pass=0; fail=0
check() { # name expected-regex actual
  if echo "$3" | grep -Eq "$2"; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }

STEPS='[{"id":"s1","text":"Sample prepared"},{"id":"s2","text":"Layers and blows correct"}]'
check "evaluator (non-admin) cannot write templates" "row-level security" "$(as $EV "insert into r18_checklist_templates(lab_id,method_code,designation,edition,steps,status) values('L1','T-99','AASHTO T 99','','$STEPS','draft');")"
check "admin creates draft template" "^TID=" "$(as $AD "insert into r18_checklist_templates(lab_id,method_code,designation,edition,steps,status,interval_months) values('L1','T-99','AASHTO T 99','','$STEPS','draft',24) returning 'TID='||id;")"
TID=$($P -c "select id from r18_checklist_templates where method_code='T-99'")
check "active needs edition" "active_needs_edition" "$(as $AD "update r18_checklist_templates set status='active' where id='$TID';")"
check "admin activates with edition" "UPDATE 1|^$" "$(as $AD "update r18_checklist_templates set edition='22', status='active' where id='$TID';")"
check "active template steps frozen" "Clone it" "$(as $AD "update r18_checklist_templates set steps='[]' where id='$TID';")"
check "tech can read templates" "^1$" "$(as $T "select count(*) from r18_checklist_templates;")"
check "pm cannot read templates" "^0$" "$(as $PM "select count(*) from r18_checklist_templates;")"
check "admin adds an in-house method" "INSERT|^$" "$(as $AD "insert into r18_inhouse_methods(lab_id,method_code,designation,title) values('L1','T-180','AASHTO T 180','in-house');")"
check "evaluator (non-admin) cannot edit the in-house list" "row-level security" "$(as $EV "insert into r18_inhouse_methods(lab_id,method_code,designation,title) values('L1','T-272','AASHTO T 272','x');")"
check "duplicate in-house method refused" "duplicate key|unique" "$(as $AD "insert into r18_inhouse_methods(lab_id,method_code,designation,title) values('L1','T-180','AASHTO T 180','dup');")"
check "tech can read the in-house list" "^1$" "$(as $T "select count(*) from r18_inhouse_methods;")"
check "pm cannot read the in-house list" "^0$" "$(as $PM "select count(*) from r18_inhouse_methods;")"
check "tech cannot change the in-house list" "0 rows|UPDATE 0|row-level|^$" "$(as $T "update r18_inhouse_methods set active=false;")"
check "list unchanged after tech attempt" "^t$" "$($P -c "select active from r18_inhouse_methods where method_code='T-180'")"
check "admin writes a catalog sync log row" "INSERT|^$" "$(as $AD "insert into r18_catalog_sync_log(lab_id,detail) values('L1','{\"added\":[\"R-28\"]}');")"
check "evaluator (non-admin) cannot write the sync log" "row-level security" "$(as $EV "insert into r18_catalog_sync_log(lab_id,detail) values('L1','{}');")"
check "admin reads the sync log" "^1$" "$(as $AD "select count(*) from r18_catalog_sync_log;")"
check "tech cannot read the sync log" "^0$" "$(as $T "select count(*) from r18_catalog_sync_log;")"
check "nobody can edit the sync log" "permission denied|^UPDATE 0" "$(as $AD "update r18_catalog_sync_log set lab_id='L2';")"
check "sync adds a catalog row once" "^1$" "$($P -c "insert into r18_test_methods(id,lab_id,code,designation,title,section,report_keys,active,sort_order) values('meth-L1-R-28','L1','R-28','AASHTO R 28','x','hotmix','[\"r18_only\"]',true,99) on conflict do nothing; select count(*) from r18_test_methods where code='R-28'")"
check "sync insert again is refused or ignored" "duplicate key|^$" "$($P -c "insert into r18_test_methods(id,lab_id,code,designation) values('meth-L1-R-28','L1','R-28','AASHTO R 28')")"
check "existing catalog row not renamed" "^AASHTO R 28$" "$($P -c "select designation from r18_test_methods where code='R-28'")"
SNAP=$($P -c "select jsonb_build_object('designation',designation,'edition',edition,'steps',steps,'interval_months',interval_months) from r18_checklist_templates where id='$TID'")
check "tech cannot create evaluation" "row-level security" "$(as $T "insert into r18_evaluations(lab_id,r18_user_id,tech_name,tech_labtrak_user_id,method_code,template_id,template_version,template_snapshot) values('L1','r-t','Terry Tech','u-tech','T-99','$TID',1,'$SNAP');")"
check "evaluator creates draft" "^EID=" "$(as $EV "insert into r18_evaluations(lab_id,r18_user_id,tech_name,tech_labtrak_user_id,method_code,template_id,template_version,template_snapshot,evaluator_name,location) values('L1','r-t','Terry Tech','u-tech','T-99','$TID',1,'$SNAP','Pat Evaluator','Dover lab') returning 'EID='||id;")"
EID=$($P -c "select id from r18_evaluations limit 1")
check "cannot insert already-signed" "start as a draft" "$(as $EV "insert into r18_evaluations(lab_id,r18_user_id,tech_name,method_code,template_id,template_version,template_snapshot,status) values('L1','r-t','X','T-99','$TID',1,'$SNAP','signed');")"
check "draft cannot be signed by plain update" "sign with r18_eval_sign" "$(as $EV "update r18_evaluations set status='signed' where id='$EID';")"
check "sign rejects unmarked steps" "needs a mark" "$(as $EV "select r18_eval_sign('$EID','{\"name\":\"Pat Evaluator\"}');")"
as $EV "update r18_evaluations set steps='[{\"id\":\"s1\",\"result\":\"pass\"},{\"id\":\"s2\",\"result\":\"fail\",\"note\":\"short a blow\"}]', overall='pass' where id='$EID';" >/dev/null
check "fail step forces overall fail" "overall result is fail" "$(as $EV "select r18_eval_sign('$EID','{\"name\":\"Pat Evaluator\"}');")"
as $EV "update r18_evaluations set steps='[{\"id\":\"s1\",\"result\":\"pass\"},{\"id\":\"s2\",\"result\":\"na\"}]', overall='pass' where id='$EID';" >/dev/null
check "tech cannot sign" "only an evaluator" "$(as $T "select r18_eval_sign('$EID','{\"name\":\"Terry\"}');")"
check "evaluator signs" "signed" "$(as $EV "select status from r18_eval_sign('$EID','{\"name\":\"Pat Evaluator\",\"typed\":true}');")"
check "server sets next_due = date + 24 months" "^$(date -d '+24 months' +%Y-%m-%d)\|.{64}$" "$($P -c "select next_due||'|'||content_hash from r18_evaluations where id='$EID'")"
check "signed record is locked" "signed and locked" "$(as $AD "update r18_evaluations set comments='edited' where id='$EID';")"
check "signed record cannot be deleted" "cannot be deleted" "$(as $AD "delete from r18_evaluations where id='$EID';")"
check "tech sees own record" "^1$" "$(as $T "select count(*) from r18_evaluations;")"
check "other tech sees none" "^0$" "$(as $O "select count(*) from r18_evaluations;")"
check "ccrl sees it" "^1$" "$(as $C "select count(*) from r18_evaluations;")"
check "ccrl cannot revise" "only an evaluator" "$(as $C "select r18_eval_revise('$EID','typo');")"
check "other tech cannot acknowledge" "only the evaluated tech" "$(as $O "select r18_eval_acknowledge('$EID','{\"name\":\"Olive\"}');")"
check "tech acknowledges in own login" "own_login" "$(as $T "select tech_ack->>'how' from r18_eval_acknowledge('$EID','{\"name\":\"Terry Tech\"}');")"
check "ack only once" "already acknowledged" "$(as $T "select r18_eval_acknowledge('$EID','{\"name\":\"Terry Tech\"}');")"
check "revise needs a reason" "say why" "$(as $EV "select r18_eval_revise('$EID','');")"
check "evaluator starts revision" "^[0-9a-f-]{36}$" "$(as $EV "select r18_eval_revise('$EID','Wrong location');")"
RID=$($P -c "select id from r18_evaluations where revision=2")
check "only one open revision" "duplicate key|one_open_revision" "$(as $EV "select r18_eval_revise('$EID','again');")"
check "revision cannot change template" "Template and revision fields" "$(as $EV "update r18_evaluations set template_version=9 where id='$RID';")"
as $EV "update r18_evaluations set location='Georgetown field office' where id='$RID';" >/dev/null
check "sign revision" "signed" "$(as $EV "select status from r18_eval_sign('$RID','{\"name\":\"Pat Evaluator\"}');")"
check "old revision superseded" "superseded\|$RID" "$($P -c "select status||'|'||superseded_by from r18_evaluations where id='$EID'")"
check "link training once" "^$" "$(as $EV "select r18_eval_link_training('$RID','tr-1');")"
check "linked" "tr-1" "$($P -c "select training_id from r18_evaluations where id='$RID'")"
check "used template cannot be deleted" "only an unused draft" "$(as $AD "delete from r18_checklist_templates where id='$TID';")"
check "admin clones new edition as v2 draft" "INSERT|^$" "$(as $AD "insert into r18_checklist_templates(lab_id,method_code,designation,edition,version,steps,status,supersedes_id) select lab_id,method_code,designation,'',2,steps,'draft',id from r18_checklist_templates where id='$TID';")"
check "two active versions blocked" "one_active|duplicate" "$(as $AD "update r18_checklist_templates set edition='25', status='active' where version=2;")"
check "retire v1 then activate v2" "UPDATE 1|^$" "$(as $AD "update r18_checklist_templates set status='retired' where id='$TID'; update r18_checklist_templates set edition='25', status='active' where version=2;")"
check "old records keep v1 snapshot" "^22$" "$($P -c "select template_snapshot->>'edition' from r18_evaluations where id='$RID'")"
check "audit trail" "create,edit_draft.*sign.*acknowledge.*revise.*supersede.*link_training" "$($P -c "select string_agg(action, ',' order by id) from r18_evaluation_audit")"
check "audit has actor names" "Pat Evaluator" "$($P -c "select string_agg(distinct actor_name, ',') from r18_evaluation_audit")"
check "tech cannot read audit" "^0$" "$(as $T "select count(*) from r18_evaluation_audit;")"
check "nobody can write audit" "permission denied|row-level" "$(as $AD "insert into r18_evaluation_audit(evaluation_id,action) values('$EID','fake');")"
check "scope-style keys with # and ASTM codes store fine" "INSERT|^$" "$(as $AD "insert into r18_checklist_templates(lab_id,method_code,designation,edition,steps,status) values('L1','T-59#SIEVE-TEST','AASHTO T 59 (Sieve Test)','','[]','draft'),('L1','C-1856-C-39','ASTM C1856 (with C39)','','[]','draft');")"
echo "rls: $pass passed, $fail failed"; [ $fail = 0 ]
