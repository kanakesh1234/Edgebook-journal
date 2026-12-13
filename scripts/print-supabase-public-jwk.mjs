#!/usr/bin/env node
/**
 * Derives the PUBLIC JWK from SUPABASE_RLS_JWT_PRIVATE_KEY in .env.local.
 * Prints ONLY: the public JWK (kty, crv, x, y, kid, alg, use, key_ops), the kid,
 * and the algorithm (ES256). NEVER reads, prints, or logs the private scalar `d`
 * or any PEM/secret material.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[m[1]] = val;
  }
  return out;
}

const envPath = path.join(process.cwd(), ".env.local");
const env = { ...loadEnvLocal(envPath), ...process.env };

const rawPriv = (env.SUPABASE_RLS_JWT_PRIVATE_KEY ?? "").trim();
const kid = (env.SUPABASE_RLS_JWT_KEY_ID ?? "").trim();

if (!rawPriv || !kid) {
  console.error("Missing SUPABASE_RLS_JWT_PRIVATE_KEY or SUPABASE_RLS_JWT_KEY_ID in .env.local");
  process.exit(1);
}

const pem = rawPriv.includes("\\n") ? rawPriv.replace(/\\n/g, "\n") : rawPriv;
const pubKey = crypto.createPublicKey(pem);
const rawJwk = pubKey.export({ format: "jwk" });

// Explicitly pick ONLY public EC fields so private scalar `d` can never appear.
const publicJwk = {
  kty: rawJwk.kty,
  crv: rawJwk.crv,
  x: rawJwk.x,
  y: rawJwk.y,
  alg: "ES256",
  use: "sig",
  key_ops: ["verify"],
  kid,
};

console.log(
  JSON.stringify(
    {
      alg: "ES256",
      kid,
      publicJwk,
    },
    null,
    2,
  ),
);
