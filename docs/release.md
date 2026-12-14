# Releasing FunnelLint

1. Update the version in package.json, package-lock.json, both version fields
   in server.json, versioned docs links and CHANGELOG.md. Check that the npm
   package name, MCP namespace and repository still agree.
2. Run `npm ci --ignore-scripts`, `npm test`, `npm run test:browser` and
   `npm run test:package`. Review the staged changes and push to main.
3. After CI succeeds, run `bash scripts/release.sh` on macOS or Linux with
   Node.js 24+, npm, zip and an authenticated GitHub CLI. It checks the commit,
   tests the bundled MCP server and previews npm contents. Review the archives,
   check the tag is unused and use `bash scripts/release.sh --publish` to create
   the public GitHub release at that commit.
4. Download and verify the public archives against SHA256SUMS. The MCP bundle
   includes its runtime dependencies and needs Node.js 24+. For the initial npm
   release, sign into the owning npm account and publish the verified tarball
   using `npm publish ./release/funnellint-0.1.0.tgz --ignore-scripts --access public`.
   Substitute the current version. Approve two-factor authentication directly
   with npm. Keep tokens out of the repository and CI logs.
5. For later npm releases, configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/)
   for this repository and `publish.yml`. Select **npm** in the manual
   **Publish release packages** workflow. It uses GitHub OIDC.
6. Select **registry-all** after the npm package is public or **registry-bundle**
   to publish the standalone bundle only. Choose one per version. Run **validate**
   for a dry run. The workflow verifies checksums and a pinned publisher before
   [registry authentication](https://modelcontextprotocol.io/registry/github-actions).
   Verify the public record and test an install from a fresh project. Refresh
   the SHA-256 example in docs/setup.md from the published bundle and confirm
   it matches the registry record. [Registry versions are immutable](https://modelcontextprotocol.io/registry/versioning).
   If you publish a bundle first, include both package formats in the next
   version after npm is available.

Pages builds the static demo from main. Set the Pages source to GitHub Actions.
To preview locally run `npm run build:site`, open `public/index.html` and run
`node scripts/test-site.mjs`. This site uses the shared checker in the browser.
It has no analytics endpoint or API key.
