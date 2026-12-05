# BredForms

[BredForms](https://form.services.hgphnm.com) is the BredServices edition of HeyForm. Form owners sign in with Bredkey, create workspaces, and publish forms that respondents can open without an account.

## License and source

The application and BredServices modifications are distributed under the [GNU Affero General Public License, version 3](LICENSE). See the [attribution and dated modification notices](NOTICE.md) for the HeyForm revision, third-party notices and brand information. The [running version's source archive](https://form.services.hgphnm.com/static/source.tar.gz) includes the application, assets, lockfiles, build scripts and deployment examples.

## Build

Use Node 22, npm and pnpm 9.15.9. The application source lives in `upstream/`. The `bredkey/` directory pins the SDK installed into the production image. Run from the repository root:

```sh
npm ci --prefix bredkey --ignore-scripts
cd upstream
pnpm install --frozen-lockfile
pnpm build:shared
pnpm --filter ./packages/server build
cp packages/server/view/index.html packages/webapp/index.html
pnpm --filter ./packages/webapp build
pnpm --filter ./packages/webapp test:unit
pnpm --filter ./packages/server test:unit
cd ..
bash deploy/package.sh /tmp/bredforms-release.tgz
```

Extract that archive into an empty directory, then run `podman build --network slirp4netns -t localhost/bredforms:7 -f Containerfile .` there. The container uses the HeyForm image pinned by digest in the Containerfile. At runtime it requires MongoDB and a Redis-compatible cache. The Quadlet units and nginx site in `deploy/` show the production layout.

## Configure Bredkey

Register a public client with your Bredkey administrator and enable self-signup for the app if appropriate. Register the exact callback URI. For the hosted service it is `https://form.services.hgphnm.com/connect/oidc/callback`.

Start with `deploy/production.env.example`. Set your site's URL, issuer, public client ID, and independent randomly generated values for `SESSION_KEY`, `FORM_ENCRYPTION_KEY` and `INTEGRATION_ENCRYPTION_KEY` in a private environment file. The included installation uses `~/bredforms/production.env` and can activate a registered client with `bash ~/bredforms/deploy/activate-bredkey bk_YOUR_PUBLIC_CLIENT_ID`. Preserve the key file with backups of the database, cache and uploads. Configure SMTP separately if workspace invitation or notification mail is required.

## Verify sign-in and publishing

Sign in with a fresh Bredkey account, verify the email address, approve access, create a workspace and publish a form. Open the share link in a second private browser session and submit an answer. Check the response in the owner's workspace.

For the isolated integration test, start disposable MongoDB and Valkey instances on localhost ports 49359 and 49360. After building, run `BREDKEY_SOURCE=/path/to/installed/bredkey node checks/bredkey-publish.mjs` from the repository root. This runs a local Bredkey server, captures test mail locally and exercises first login, workspace creation, publication and anonymous opening.

## Site administration

Open [Site administration](https://form-admin.services.hgphnm.com/admin) to browse users, workspaces and forms, suspend or restore a form, and pause or resume creation of workspaces and forms. Regular owners retain their own publishing settings. Existing submissions survive suspension.

The console uses a separate Bredkey public client and hostname. Register the exact callback `https://form-admin.services.hgphnm.com/admin/callback` and configure its client ID as `BREDFORMS_ADMIN_CLIENT_ID`. Set `BREDFORMS_ADMIN_SUB` to the intended owner's immutable subject from the verified Bredkey issuer. Keep both in the private production environment. Install the isolated nginx site in `deploy/nginx-admin.conf`. The console checks the signed identity and keeps one-hour admin sessions in Redis using host-only cookies. Clearing the subject and restarting the service disables access.

The hosted owner console is configured. Sign in with your existing Bredkey account. Both creation settings default to allowed. Use the Forms tab to take a form offline or restore it. The workspace brand kit and the public form using it display the BredServices PNG wordmark.
