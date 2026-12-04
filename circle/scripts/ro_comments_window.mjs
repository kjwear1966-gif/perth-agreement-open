import { neon } from '@neondatabase/serverless';
import fs from 'fs';
const env=Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split(/\n/).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^["']|["']$/g,'')]}));
const sql=neon(env.DATABASE_URL||env.POSTGRES_URL||env.DATABASE_URL_UNPOOLED);
const rows=await sql`
  SELECT id, kind, status, created_at,
         created_at AT TIME ZONE 'Australia/Perth' AS created_awst,
         (name IS NOT NULL AND length(trim(name))>0) AS has_name,
         (email IS NOT NULL AND length(trim(email))>0) AS has_email,
         length(body) AS body_len,
         university_id IS NOT NULL AS has_uni,
         is_private
  FROM comments
  WHERE created_at >= TIMESTAMPTZ '2026-11-06 14:00:00+00'
    AND created_at <  TIMESTAMPTZ '2026-11-06 16:00:00+00'
  ORDER BY created_at`;
const contact=await sql`
  SELECT id, status, created_at,
         created_at AT TIME ZONE 'Australia/Perth' AS created_awst,
         origin,
         length(message) AS msg_len
  FROM contact_messages
  WHERE created_at >= TIMESTAMPTZ '2026-11-06 14:00:00+00'
    AND created_at <  TIMESTAMPTZ '2026-11-06 16:00:00+00'
  ORDER BY created_at`;
const evening=await sql`
  SELECT id, kind, status,
         created_at AT TIME ZONE 'Australia/Perth' AS created_awst,
         length(body) AS body_len,
         university_id IS NOT NULL AS has_uni
  FROM comments
  WHERE created_at >= TIMESTAMPTZ '2026-11-06 12:00:00+08'
    AND created_at <  TIMESTAMPTZ '2026-11-07 00:00:00+08'
  ORDER BY created_at`;
const near=await sql`
  SELECT id, kind, status,
         created_at AT TIME ZONE 'Australia/Perth' AS created_awst,
         length(body) AS body_len,
         university_id IS NOT NULL AS has_uni
  FROM comments
  WHERE created_at >= TIMESTAMPTZ '2026-11-06 22:40:00+08'
    AND created_at <  TIMESTAMPTZ '2026-11-06 23:00:00+08'
  ORDER BY created_at`;
console.log(JSON.stringify({near_2248_awst:near, utc_14_16:rows, contact_utc_14_16:contact, evening_awst:evening},null,2));
