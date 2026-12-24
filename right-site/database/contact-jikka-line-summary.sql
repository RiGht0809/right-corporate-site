-- Apply after contact-line-dispatch.sql. Keep the existing service-only ACL,
-- queue lease, notification destination and retry key. No backfill or resend.
create or replace function contact_private.claim_line_notice() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target text;
  summary jsonb;
  item contact_private.line_outbox%rowtype;
  claim_time timestamptz := clock_timestamp();
begin
  select group_id into target from contact_private.line_group where singleton;
  if target is null or target !~ '^C[0-9a-fA-F]{32}$' then return null; end if;

  -- LINE retains a retry key for 24h. Once the first delivery could be older
  -- than that, request manual review instead of risking a duplicate.
  update contact_private.line_outbox set status='review',last_result='check_previous_delivery',lease_id=null,lease_until=null
    where (status='pending' or (status='sending' and lease_until<=claim_time))
      and (first_attempt_at<=claim_time-interval '23 hours' or target_group<>target);
  select * into item from contact_private.line_outbox where
    (status='pending' and next_attempt_at<=claim_time) or (status='sending' and lease_until<=claim_time)
    order by created_at,receipt limit 1 for update skip locked;
  if not found then return null; end if;
  update contact_private.line_outbox set status='sending', attempts=attempts+1,
    lease_id=gen_random_uuid(),lease_until=claim_time+interval '90 seconds',target_group=target,
    first_attempt_at=coalesce(first_attempt_at,claim_time)
    where receipt=item.receipt returning * into item;
  -- Preserve only known, complete lines. The caller never receives the raw memo,
  -- name, address, requested time, phone or email. Ignore edited or ambiguous lines.
  with source as (
    select details->>'topic' as topic,
           string_to_array(replace(details->>'message', E'\r\n', E'\n'), E'\n') as lines
    from contact_private.inquiries where receipt=item.receipt
  ), parsed as (
    select topic, cardinality(lines)<>7 as extra,
      case when count(*) filter (where starts_with(line, '利用状況：')) = 1
           then min(substr(line, 6)) filter (where starts_with(line, '利用状況：')) end as home,
      case when count(*) filter (where starts_with(line, '名義：')) = 1
           then min(substr(line, 4)) filter (where starts_with(line, '名義：')) end as owner,
      case when count(*) filter (where starts_with(line, 'ご家族の状況：')) = 1
           then min(substr(line, 8)) filter (where starts_with(line, 'ご家族の状況：')) end as family,
      case when count(*) filter (where starts_with(line, 'ご希望：')) = 1
           then min(substr(line, 5)) filter (where starts_with(line, 'ご希望：')) end as goal,
      case when count(*) filter (where starts_with(line, '資料：')) = 1
           then min(substr(line, 4)) filter (where starts_with(line, '資料：')) end as docs,
      case when count(*) filter (where starts_with(line, '「')) = 1
           then min(line) filter (where starts_with(line, '「')) end as question
    from source cross join lateral unnest(lines) as l(line)
    where '実家の売却準備チェックを見て相談します。' = any(lines)
    group by topic, lines
  )
  select jsonb_build_object(
    'topic',case when topic=any(array['売却', '購入', '相続', '住み替え', '賃貸', '通信', 'その他']::text[]) then topic end,
    'home',case when home=any(array['空き家になっている', '自分や家族が住んでいる', '人に貸している', 'その他・よくわからない']::text[]) then home end,
    'owner',case when owner=any(array['自分だけ', '親や親族の一人', '亡くなった方の名義が残っている', '共有名義・土地と建物で名義が違う', 'よくわからない']::text[]) then owner end,
    'family',case when family=any(array['方向性を確認できている', 'まだ話していない・相談中', '意見が分かれている・連絡がつかない', '所有者ご本人の意思を確認しにくい', '自分だけで考えている・よくわからない']::text[]) then family end,
    'goal',case when goal=any(array['売るか、残すかを考えたい', '売却へ向けて順番を知りたい', '期限があるので急いで相談したい', 'まだ何も決めていない']::text[]) then goal end,
    'docs',case when string_to_array(docs,'、') <@ array['固定資産税の納税通知書・課税明細', '土地・建物の登記事項証明書', '間取り図・測量図など', '購入時の契約書やリフォーム記録', '手元にない・不明']::text[]
                 and cardinality(string_to_array(docs,'、')) between 1 and 4
                then string_to_array(docs,'、') end,
    'question',case when question=any(array['「残す場合と売る場合を比べる」について、進め方を教えてください。',
            '「売却を考える理由と希望時期を整理」について、進め方を教えてください。',
            '「期限と理由を先に伝える」について、進め方を教えてください。',
            '「気になることを一つ決める」について、進め方を教えてください。',
            '「家族で話す日を決める」について、進め方を教えてください。',
            '「意見の違いと連絡状況を整理する」について、進め方を教えてください。',
            '「所有者の意思を確認できる方法を相談」について、進め方を教えてください。',
            '「所有者ご本人の希望を確認」について、進め方を教えてください。',
            '「相続の手続き状況を整理する」について、進め方を教えてください。',
            '「土地と建物それぞれの所有者を確認」について、進め方を教えてください。',
            '「まずは土地と建物の名義を確かめる」について、進め方を教えてください。',
            '「賃貸借契約の内容を確認」について、進め方を教えてください。']::text[]) then question end,
    'extra',extra
  ) into summary from parsed;
  return jsonb_build_object('receipt',item.receipt,'group',target,'retryKey',item.retry_key,'lease',item.lease_id,'summary',summary);
end $$;
