import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bredkey-flow-"));
const port = 49362;
const base = `http://127.0.0.1:${port}`;
process.env.DATABASE_PATH = path.join(directory, "test.sqlite");
process.env.OIDC_JWKS_PATH = path.join(directory, "jwks.json");
process.env.OIDC_ISSUER = base;
process.env.DASHBOARD_ORIGIN = base;
process.env.BOOTSTRAP_SECRET = "test-secret";
const { server } = await import(
  path.resolve(process.env.BREDKEY_SOURCE, "server/index.mjs")
);
await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
const jar = new Map();
function saveCookies(response) {
  for (const item of response.headers.getSetCookie()) {
    const [name, value] = item.split(";")[0].split("=");
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
}
async function fakeMailServer() {
  const keyFile = path.join(directory, "mail-key.pem");
  const certFile = path.join(directory, "mail-cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-noenc",
      "-keyout",
      keyFile,
      "-out",
      certFile,
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost",
    ],
    { stdio: "ignore" },
  );
  const certificate = fs.readFileSync(certFile, "utf8");
  tls.setDefaultCACertificates([
    ...tls.getCACertificates("default"),
    certificate,
  ]);
  let code,
    signupCode,
    message = "";
  const mail = tls.createServer(
    { key: fs.readFileSync(keyFile), cert: certificate },
    (socket) => {
      socket.write("220 test mail\r\n");
      let buffer = "",
        data = false;
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        let end;
        while ((end = buffer.indexOf("\r\n")) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data) {
            if (line === ".") {
              data = false;
              socket.write("250 accepted\r\n");
            } else {
              message += `${line}\r\n`;
              const found = /sign-in code is (\d{6})/.exec(line);
              if (found) code = found[1];
              const foundSignup = /verification code is (\d{6})/.exec(line);
              if (foundSignup) signupCode = foundSignup[1];
            }
          } else if (line.startsWith("EHLO")) socket.write("250 test mail\r\n");
          else if (line === "DATA") {
            data = true;
            message = "";
            socket.write("354 send message\r\n");
          } else if (line === "QUIT") {
            socket.write("221 bye\r\n");
            socket.end();
          } else socket.write("250 ok\r\n");
        }
      });
    },
  );
  await new Promise((resolve) => mail.listen(0, "localhost", resolve));
  process.env.SMTP_HOST = "localhost";
  process.env.SMTP_PORT = String(mail.address().port);
  process.env.SMTP_SECURITY = "tls";
  process.env.SMTP_FROM = "test@example.test";
  return {
    get code() {
      return code;
    },
    get signupCode() {
      return signupCode;
    },
    get message() {
      return message;
    },
    async close() {
      delete process.env.SMTP_HOST;
      delete process.env.SMTP_PORT;
      delete process.env.SMTP_SECURITY;
      delete process.env.SMTP_FROM;
      await new Promise((resolve) => mail.close(resolve));
    },
  };
}
async function request(url, method = "GET", body, csrf, extraHeaders = {}) {
  const headers = {
    Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    ...extraHeaders,
  };
  if (method !== "GET") {
    headers.Origin ||= base;
    headers["Content-Type"] = "application/json";
    headers["X-Bredkey-CSRF"] = csrf;
  }
  const response = await fetch(new URL(url, base), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  saveCookies(response);
  return response;
}

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const root = path.resolve("upstream/packages/server");
process.env.TS_NODE_PROJECT = path.join(root, "tsconfig.json");
const require = createRequire(path.join(root, "package.json"));
require("ts-node/register/transpile-only");
const { E2EClient } = require("./test/e2e/helpers/client.ts");
const gql = require("./test/e2e/helpers/gql.ts");
const formBase = "http://127.0.0.1:49363";
const mail = await fakeMailServer();
let proc;
try {
  let csrf = (await (await request("/api/session")).json()).csrfToken;
  async function post(url, data, expected) {
    const response = await request(url, "POST", data, csrf);
    assert.equal(
      response.status,
      expected,
      url + " " + (response.ok ? "" : await response.text()),
    );
    return response.json();
  }
  csrf = (
    await post(
      "/api/bootstrap",
      {
        email: "admin@example.test",
        secret: "test-secret",
        password: "an isolated admin password",
        acceptPolicies: true,
      },
      201,
    )
  ).csrfToken;
  const { clientId } = await post(
    "/api/apps",
    { name: "BredForms", redirectUris: [formBase + "/connect/oidc/callback"] },
    201,
  );
  const email = "member@example.test",
    password = "isolated member passphrase";
  await post("/api/invites", { email }, 201);
  const token = /invite\?token=([A-Za-z0-9_-]+)/.exec(mail.message)[1];
  jar.clear();
  csrf = (await (await request("/api/session")).json()).csrfToken;
  csrf = (
    await post(
      "/api/invites/accept",
      { email, password, token, acceptPolicies: true },
      201,
    )
  ).csrfToken;
  jar.clear();
  csrf = (await (await request("/api/session")).json()).csrfToken;
  const login = await request(
    "/api/login/password",
    "POST",
    { email, password },
    csrf,
  );
  assert.ok(login.ok, await login.text());
  csrf = (await post("/api/login/verify", { code: mail.code }, 200)).csrfToken;
  const log = fs.openSync(path.join(directory, "forms.log"), "w", 0o600);
  proc = spawn(process.execPath, ["dist/main.js"], {
    cwd: root,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      NODE_ENV: "test",
      APP_HOMEPAGE_URL: formBase,
      APP_LISTEN_HOSTNAME: "127.0.0.1",
      APP_LISTEN_PORT: "49363",
      MONGO_URI:
        "mongodb://127.0.0.1:49359/test_" + randomBytes(5).toString("hex"),
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: "49360",
      APP_DISABLE_REGISTRATION: "true",
      DISABLE_LOGIN_WITH_PASSWORD: "true",
      OIDC_ALLOW_PROVISIONING: "true",
      OIDC_CLIENT_AUTH_METHOD: "bredkey",
      OIDC_CLIENT_ID: clientId,
      SESSION_KEY: randomBytes(32).toString("hex"),
      FORM_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    },
  });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (proc.exitCode !== null) break;
    try {
      ready = (await fetch(formBase + "/api/config")).ok;
      if (ready) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(
    ready,
    "Forms startup failed. Check the disposable MongoDB and Valkey listeners.",
  );
  const owner = new E2EClient({ baseUrl: formBase });
  const start = await owner.restGet("/connect/oidc?state=" + owner.deviceId);
  let loc = (await request(start.headers.get("location"))).headers.get(
    "location",
  );
  for (let i = 0; i < 4 && loc?.startsWith("/api/interaction/"); i++) {
    const confirmed = await post(loc + "/confirm", {}, 200);
    loc = (await request(confirmed.redirectUrl)).headers.get("location");
  }
  assert.ok(
    loc?.startsWith(formBase + "/connect/oidc/callback?"),
    "expected Forms callback",
  );
  await owner.restGet(loc.slice(formBase.length));
  assert.ok(owner.isAuthenticated(), "expected new HeyForm session");
  const team = await owner.gqlOk("createTeam", gql.CREATE_TEAM_GQL, {
    input: { name: "Test workspace", projectName: "Test project" },
  });
  const teams = await owner.gqlOk("teams", gql.TEAMS_GQL);
  const projectId = teams.find((t) => t.id === team).projects[0].id;
  const formId = await owner.gqlOk("createForm", gql.CREATE_FORM_GQL, {
    input: { projectId, name: "Publishing check", kind: 1, interactiveMode: 1 },
  });
  const { version } = await owner.gqlOk("formDetail", gql.FORM_DETAIL_GQL, {
    input: { formId },
  });
  const drafts = [
    { id: "question", kind: "short_text", title: ["Does this work?"] },
    { id: "end", kind: "thank_you", title: ["Thank you"] },
  ];
  const update = await owner.gqlOk(
    "updateFormSchemas",
    gql.UPDATE_FORM_SCHEMAS_GQL,
    { input: { formId, version, drafts } },
  );
  assert.ok(
    await owner.gqlOk("publishForm", gql.PUBLISH_FORM_GQL, {
      input: { formId, version: update.version, drafts },
    }),
  );
  const visitor = new E2EClient({ baseUrl: formBase });
  assert.ok(
    await visitor.gqlOk("openForm", gql.OPEN_FORM_GQL, { input: { formId } }),
  );
  console.log(
    "PASS: Bredkey member password + email code, OIDC consent, verified callback, first account, owned workspace, form publication and anonymous opening.",
  );
} finally {
  proc?.kill();
  await mail.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  fs.rmSync(directory, { recursive: true, force: true });
}
