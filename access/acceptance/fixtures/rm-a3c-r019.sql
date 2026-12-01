-- CI only. Exact R019 trigger and function excerpt from Commonplace #235 fixture.
-- Never execute this fixture in General_apps or publish an actual audio request.
create or replace function akatsuki_audio_enqueue() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_voice text; v_rate text; v_fmt text; v_n int;
begin
  if new.kind <> 'audio.wanted' or new.to_app <> 'tts' then return new; end if;
  v_n := jsonb_array_length(coalesce(new.payload->'items','[]'));
  if v_n > 2000 then perform akatsuki_fail('AK110','too_large', format('audio.wanted has %s items — max 2000 per request', v_n)); end if;

  select coalesce(new.payload->>'voice', vo.schema->'values'->(new.payload->>'lang')->>'default')
    into v_voice from akatsuki_vocab vo where vo.user_id = new.user_id and vo.ns = 'enum' and vo.id = 'tts_voice';
  if v_voice is null then perform akatsuki_fail('AK102','missing_field', format('no voice for lang %s', new.payload->>'lang')); end if;
  v_rate := coalesce(new.payload->>'rate', '-15%');
  v_fmt  := coalesce(new.payload->>'format', 'audio-24khz-48kbitrate-mono-mp3');

  insert into akatsuki_audio as a (lang, key, text, kind, voice, rate, format, user_id, req_seq)
  select new.payload->>'lang', i->>'key', normalize(i->>'text', NFC), coalesce(i->>'kind','word'), v_voice, v_rate, v_fmt, new.user_id, new.seq
    from jsonb_array_elements(new.payload->'items') i
   where coalesce(i->>'key','') <> '' and coalesce(i->>'text','') <> ''
  on conflict (lang, key) do update set
    text = excluded.text, kind = excluded.kind, voice = excluded.voice, rate = excluded.rate, format = excluded.format,
    req_seq = excluded.req_seq, status = 'wanted', attempts = 0, error = null, updated_at = now()
  where a.status = 'failed'
     or (a.text, a.voice, a.rate, a.format) is distinct from (excluded.text, excluded.voice, excluded.rate, excluded.format);

  update akatsuki_requests set status = 'delivered', delivered_at = now() where seq = new.seq;
  return new;
end $$;

drop trigger if exists akatsuki_audio_enqueue on akatsuki_requests;
create trigger akatsuki_audio_enqueue after insert on akatsuki_requests
  for each row when (new.kind = 'audio.wanted') execute function akatsuki_audio_enqueue();
