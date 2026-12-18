# Releasing Typography Stylist

How this plugin gets from a git commit to users' WordPress dashboards — and
why each piece exists. GitHub is the source of truth; WordPress.org is a
deploy target. This doc is GitHub-only (excluded from the distributed zip by
`.distignore`).

## 1. The mental model

```
main branch (git)
   │  you publish a GitHub Release with tag vX.Y.Z
   ▼
GitHub Actions (release-deploy.yml)
   │  npm ci --ignore-scripts → version guard → npm run build
   ▼
WordPress.org SVN  (https://plugins.svn.wordpress.org/typography-stylist)
   ├─ trunk/        ← rsync of the repo minus .distignore
   ├─ tags/X.Y.Z/   ← snapshot copied from trunk
   └─ assets/       ← synced from .wordpress-org/ (banners, icons, screenshots)
   ▼
wp.org release confirmation  ← email to committers; the new tag is held
   │                           until a committer confirms it
   ▼
wp.org serves the version named by readme.txt's `Stable tag`
```

Things that follow from this model:

- **`Stable tag` in readme.txt is the actual "go live" switch.** wp.org
  serves whatever version `Stable tag` names, from `tags/X.Y.Z/`. Committing
  to trunk does nothing user-visible until the Stable tag points at a tag
  that exists. This is also the #1 way releases go wrong (tag pushed, Stable
  tag forgotten, or vice versa) — which is why CI runs
  `scripts/check-versions.js` before every deploy.
- **SVN here is not version control — it's a delivery mechanism.** Never
  hand-edit SVN trunk anymore; the next CI deploy rsyncs over it (with
  deletion). History lives in git.
- **`.distignore` decides what ships.** Both the CI deploy and
  `npm run package` read it. Dev files (tests, configs, GitHub docs) never
  reach users; new production modules ship automatically. `npm run package`
  also stops when a file would ship that git does not track and that is not
  in a build output path (`assets/js/*.min.js`, `assets/css/*.min.css`,
  `blocks/typography-stylist/build/`), such as a local `todo/notes.md` or a
  stale folder, and names the file (#390). The check reads the path only.
- **The build happens in CI.** Minified JS/CSS and
  `blocks/typography-stylist/build/` are gitignored, so a plain checkout is
  not installable — `npm run build` in the workflow produces them before the
  rsync. (This is also why the GitHub repo zip download is NOT an installable
  plugin — point people at Releases instead.)

## 2. Why GitHub Releases, not GitHub Packages

GitHub **Packages** is a set of package registries — npm, Docker/OCI
containers, Maven, NuGet, RubyGems. A WordPress plugin zip is none of those;
it's a downloadable artifact tied to a version, which is exactly what a
GitHub **Release asset** is. So "Packages" on the repo page stays empty
forever, by design, and "Releases" fills up — one entry per version, with
human-written notes and an installable `typography-stylist.zip` attached.

## 3. One-time setup

### 3a. WordPress.org SVN credentials → GitHub secrets

The deploy workflows authenticate to wp.org SVN with two repository secrets.
Add them in the GitHub web UI (no CLI needed):

**Repo → Settings → Secrets and variables → Actions → New repository secret**

| Secret | Value |
|---|---|
| `SVN_USERNAME` | `matthewneilcowan` |
| `SVN_PASSWORD` | your wp.org **SVN password** — see below |

**SVN password gotcha:** wordpress.org supports a separate SVN-specific
password so your main login never lives in CI (and it's *required* if the
account has 2FA enabled). Generate it at **profiles.wordpress.org → Edit
Profile → Account & Security → SVN password** *(verify the exact menu — this
UI has moved before)*. Use that value, not your login password.

> Timing note: add the secrets only **after** any in-flight manual SVN work
> is committed, so the first automated run starts from a clean SVN state.

### 3b. GitHub Actions settings

Repo → Settings → Actions → General: "Allow all actions and reusable
workflows" (or allowlist `10up/*` and `shivammathur/*`). The default
workflow permissions can stay **read-only** — `release-deploy.yml` requests
`contents: write` for itself to attach the zip.

## 4. Standard release checklist (stable)

1. **Bump the version in all six places** (check-versions.js enforces this):
   - `typography-stylist.php` — plugin header `Version:`
   - `typography-stylist.php` — `define('TYPOST_VERSION', ...)`
   - `readme.txt` — `Stable tag:`
   - `package.json` — `version`
   - `package-lock.json` — top-level `version`
   - `package-lock.json` — `packages[""].version`

   Also bump **the version of each bundled module whose JS or CSS
   changed since the last tag** — `TYPOST_GP_VERSION`
   (`glyphs-panel/glyphs-panel.php`), `TYPOST_PS_VERSION`
   (`paragraph-styles/paragraph-styles.php`), `TYPOST_VF_VERSION`
   (`variable-fonts/variable-fonts.php`). A module's version is the `?ver=`
   on its scripts and styles, so without a bump a browser can keep the
   previous release's files. Run `node scripts/check-versions.js --modules`:
   it compares each module's `assets/` with the previous stable tag (the
   highest `vX.Y.Z` tag lower than this version, betas excluded) and marks
   each module whose files changed but whose constant did not. Bump the
   patch number of each module it marks (2.3.2: `5c0f589`). It checks only
   `assets/`, because step 2 changes every module's catalogues each release,
   and PHP or catalogue changes do not change what a browser caches. CI runs
   the same check on a `release/*` PR, and the deploy runs it again in tag
   mode, so a missed bump fails before the release ships (#287). The check
   needs the tags: run `git fetch --tags` first if your clone has none.
2. **Rebuild the translation catalogues** if any user-facing string changed
   this cycle. The `.po`/`.pot` files are edited by hand; the compiled `.mo`
   and the JavaScript `.json` files are generated, and stale ones ship
   silently — nothing fails, translations just quietly stop updating.

   ```bash
   wp i18n make-mo languages languages
   wp i18n make-json languages languages --no-purge      --use-map='{"blocks/typography-stylist/edit.js":"blocks/typography-stylist/build/index.js","blocks/typography-stylist/build/index.js":"blocks/typography-stylist/build/index.js","assets/js/block-editor.js":"assets/js/block-editor.js"}'
   ```

   Notes that are easy to get wrong here:
   - **`--no-purge` is required.** Without it, make-json strips the JS strings
     out of the `.po` files it just read.
   - **The map names three files.** `edit.js` is bundled into
     `build/index.js`, so it maps there. `build/index.js` and
     `assets/js/block-editor.js` each map to themselves: with `--use-map`,
     `make-json` drops each reference to a file the map does not name, and
     the catalogues name these two files for every script string. WordPress
     always derives the translation filename from the *unminified* path, so
     one file serves both `block-editor.js` and `block-editor.min.js`.
   - **After a new `make-pot` the map above is not enough** (#357): since
     2.4.0 the inline editor's strings are also in
     `assets/js/inline-editor/`, and `make-pot` then names those files.
     Each needs an entry that maps it to `assets/js/block-editor.js`. Read
     `languages/README.md` before you run `make-json`.
   - **Check `X-Domain` is `typography-stylist`** in all three catalogues. It
     is what prefixes every generated `.json` filename, and a wrong value
     produces files WordPress will never look for. It has been wrong before.
   - **A module needs its own commands**, not the two above, if its strings
     changed. `glyphs-panel/`, `paragraph-styles/` and `variable-fonts/`
     each have their own domain and `languages/` directory. Run `make-mo`
     and `make-json --no-purge` on that directory, with no `--use-map`: the
     core map names no module file, so it would drop every module string.
     A module catalogue names its scripts relative to the module folder
     (`assets/js/admin.js`), but WordPress looks for the hash of the path
     from the plugin root (`variable-fonts/assets/js/admin.js`), so rename
     each new `.json` file to that hash. `languages/README.md`, "Make the
     `.json` files", has the steps.

   Confirm the result rather than assuming it: the new string should appear in
   the `.mo` (`wp i18n make-mo` reports the file count) and in the matching
   `languages/*.json`.

   Every release, even with no string changes: set
   `Project-Id-Version: Typography Stylist X.Y.Z` in each catalogue that
   carries it (the core `.pot` and every `.po`, modules included), then run
   `wp i18n make-mo` in all four `languages/` directories, because the `.mo`
   carries the header too. The rebuilt `.mo` must hold the same entries as
   before; only the header changes.

3. Add a changelog entry in `readme.txt` (recent releases) and move older
   entries to `changelog.txt` if the readme section is growing. Entries for
   not-yet-released fixes are parked in `changelog.txt` only (the wp.org
   listing renders readme.txt's whole Changelog section immediately via the
   assets sync, but changelog.txt never reaches the listing) — copy them
   into readme.txt now, under this release's heading. Add the same section
   to the `## Changelog` list in `README.md` (`### Version X.Y.Z`).
4. Push to `main`; wait for **CI** to go green (it runs the version
   consistency check, both test suites, and a production build; on a
   `release/*` PR it also runs the module version check from step 1).
5. **GitHub → Releases → Draft a new release**: create tag `vX.Y.Z` on
   `main`, title it, write the release notes (users see these — the
   changelog entry is a good start). Leave "Set as a pre-release" UNCHECKED.
6. **Publish.** Watch the **Release Deploy** run in the Actions tab.
7. **Confirm the release on wp.org.** A green deploy only means the tag is
   in SVN. wp.org then emails the plugin committers, and the listing and
   the download zip do not change until a committer confirms the release —
   from the link in that email, or at
   https://wordpress.org/plugins/developers/releases/ (log in first). This
   is not instant: for 2.3.0 the tag was committed at 13:49 UTC and the zip
   went live at 15:39 UTC, during a directory-wide delay that other
   developers reported in the Make WordPress Slack #pluginreview channel.
   Until then the API
   (`api.wordpress.org/plugins/info/1.2/?action=plugin_information&request[slug]=typography-stylist`)
   keeps reporting the previous version and
   `downloads.wordpress.org/plugin/typography-stylist.X.Y.Z.zip` returns
   404. That is the expected waiting state, not a failed deploy — do not
   re-tag, bump to the next patch version, or touch `tags/X.Y.Z/` while
   the release is waiting.
8. **Expect a separate delay on auto-updates.** After confirmation, the
   "Protect the Shire" review holds each new release back from
   **auto-updates** for a cooldown while it is scanned
   ([announcement](https://wordpress.org/news/2026/06/pts/), June 2026: up
   to 24 hours; later cut to 6 hours in a Slack post, and the plugin page
   shows the current delay). A release that scores as high risk is blocked
   from the update API. This is a different gate from step 7: confirmation
   decides when the release exists on wp.org at all, and the cooldown decides
   when sites start updating to it on their own. Which other surfaces the
   cooldown holds is not documented, so to verify during it, install the
   zip from the listing rather than waiting for a test site to auto-update.
9. Verify: wp.org listing shows the new version; `typography-stylist.zip` is
   attached to the GitHub Release; install/update on a test site works.

Tag format is always `vX.Y.Z` (the workflow strips the `v` when comparing
against the plugin's version strings).

## 5. Beta releases

Betas live on GitHub only — wp.org has no beta channel and the deploy
workflow never touches SVN for a pre-release.

1. Bump plugin header, `TYPOST_VERSION`, and `package.json` to the **next**
   version (e.g. `2.2.0`). **Leave `Stable tag` at the current stable
   release** — the version guard fails the build if a beta tries to move it.
2. Draft a release with tag `vX.Y.Z-beta.N` (e.g. `v2.2.0-beta.1`) and
   **check "Set as a pre-release"**.
3. Publish. CI attaches an installable `typography-stylist.zip` to the
   pre-release; testers download and install it manually (Plugins → Add New
   → Upload Plugin). wp.org users are unaffected.

## 6. Hotfixes

There is no `develop` branch, and a hotfix does not need one: the deploy
builds the commit the release **tag** points at, not the tip of `main`
(`release-deploy.yml` runs on `release: published` and checks out the tag).
So the release tags are the "released" line, and `main` is the integration
branch. If `main` hasn't diverged from the last release, a hotfix is just a
small stable release from `main`. If `main` holds unreleased work:

1. **Branch from the release tag, not from `main`:**
   `git switch -c release/2.3.5 v2.3.4`. Name it `release/X.Y.Z` — CI runs
   the module version check only when the PR's head branch starts with
   `release/` (`ci.yml`).
2. **Apply the fix** (write it there, or cherry-pick it from `main`). Add a
   test that fails without it, as for any bug fix.
3. **Version: the next patch number, `X.Y.Z+1`.** A four-part version
   (`2.3.4.1`) does not work: `parseStable()` in `scripts/check-versions.js`
   reads only `X.Y.Z`, and the module check, which always runs in tag mode,
   fails with "cannot read the release version". If `main`'s parked
   entries in `changelog.txt` already sit under that number, the hotfix
   takes it anyway and `main`'s work moves to the next one (step 7).
   Bump all six places, plus any module constant whose `assets/` the fix
   changed (§4 step 1), and set `Project-Id-Version` (§4 step 2).
4. **Changelog:** a `= X.Y.Z =` section in readme.txt and changelog.txt,
   and a `### Version X.Y.Z` section in README.md, each with the hotfix
   entry only. readme.txt on this branch comes
   from the tag, so it holds no unreleased text from `main`.
5. **PR the branch** (CI runs on every pull request, whatever its base) and
   wait for green. Do not merge it into `main` yet if you want the release
   to come from the exact tested commit — the release can target the branch.
6. **Draft the GitHub Release** with tag `vX.Y.Z` and set **Target** to the
   `release/X.Y.Z` branch (not `main`). Then §4 steps 6–9 as normal:
   publish, watch the deploy, confirm on wp.org.
7. **Merge the branch back into `main`.** `main`'s six version sources
   still name the previous release (versions bump at a release's start), so
   they take the hotfix's numbers without conflict. Expect conflicts in
   `changelog.txt` and README.md: keep the hotfix section, and move
   `main`'s parked entries to the next patch number. Docs on `main` that
   label unreleased work with the number the hotfix took ("v2.3.5+" in
   CLAUDE.md, docs/decisions/, module CLAUDE.md files, DOCUMENTATION.md)
   need the new number too; `grep -rn "X.Y.Z"` finds them. The merge is
   also what makes the hotfix tag an ancestor of `main`, so the next
   release's module check diffs against it. Compiled `.mo` files conflict
   as binaries: rebuild each from its merged `.po` (§4 step 2) instead of
   picking a side. The merge commit on `release/X.Y.Z` runs CI's module
   check again, against the tag before the hotfix, so it flags every
   module whose `assets/` `main` changed: bump those module constants in
   the merge, since their next release needs the bump anyway.

Between the release and the merge back, do not run the readme/assets sync
(§7) from `main`: it would put `main`'s readme on the listing. Run it from
the `release/X.Y.Z` branch if you need it.

## 7. Readme / assets updates without a release

Every stable release already ships readme.txt and `.wordpress-org/` assets —
the release deploy rsyncs readme.txt into trunk + the tag and syncs
`.wordpress-org/` → `assets/`. This section is for updating those **between**
releases.

**Check readme.txt first.** The sync writes `readme.txt` into trunk **and**
`tags/<Stable tag>/`, and the listing renders from that tag. When `main`'s
readme.txt already describes the next, unreleased version (its features,
its changelog, a release PR that is merged but not yet published), a sync
puts that text on the listing of the current version, whose download does
not have those features. This happened once, from a blueprint-only sync
run while 2.3.4 was in progress. Before every sync, diff `readme.txt`
against the last release tag: `git diff v<last release> -- readme.txt`
(for example `git diff v2.3.4 -- readme.txt`). If it holds unreleased
text, make a branch from `main`, restore `readme.txt` from the tag, make
only the change you want, and run the workflow from that branch. Do not
merge that branch.

Edit `readme.txt` or files in `.wordpress-org/` (banners, icons,
screenshots), push to `main`, then run the workflow by hand: **Actions →
WP.org Readme/Assets Sync → Run workflow** (branch `main`). It updates
wp.org directly, no version bump needed. Use it for:

- Bumping `Tested up to:` after a new WordPress release (keeps the "Tested
  with your version of WordPress" badge accurate — do this at least each WP
  release; the directory derates listings that look stale).
- Readme typos or FAQ additions.
- Swapping screenshots. Files deleted from `.wordpress-org/` are deleted
  from wp.org `assets/` too (the sync is destructive by design — that's how
  stale junk gets cleaned out).

Screenshot conventions: `screenshot-N.png` (or .jpg) in `.wordpress-org/`,
captions come from the numbered list in readme.txt's `== Screenshots ==`
section (caption N ↔ screenshot-N). Banners: `banner-772x250.png` +
`banner-1544x500.png` (2x). Icons: `icon-128x128.png` + `icon-256x256.png`.

**Live Preview blueprint:** `.wordpress-org/blueprints/blueprint.json` powers
the "Live Preview" button on the wp.org plugin page. It boots the plugin in
WordPress Playground, downloads three OFL demo fonts from the google/fonts
GitHub repo (Style Script for swashes/stylistic sets, EB Garamond for swash
italic caps + a weight axis, Fraunces for custom SOFT/WONK variable axes),
installs them through the plugin's own font-kit pipeline via a `runPHP` step,
and lands in the editor on a demo post whose headline is pre-set in Style
Script with swashes enabled. It syncs to SVN `assets/blueprints/` like any
other asset. The font URLs are pinned to one google/fonts commit, so a
rename on that repo's `main` cannot break them; if the demo ever stops
installing fonts, check that those raw.githubusercontent.com URLs still
resolve. To move the pin, pick a newer google/fonts commit, replace the SHA
in all four URLs (they sit in one long `runPHP` line), and check that each
file still exists at that path. When a demo font does not download, the demo
still opens, with a paragraph at the top of the post that names the missing
fonts and asks the visitor to reload. The demo-post step throws when the
post is not created as ID 1000, so Playground shows "Blueprint execution
failed" instead of landing on "You attempted to edit an item that does not
exist". A Live Preview that loads wp-admin with no CSS or JS (every
`/wp-includes/` and `/wp-admin/` file 403) is not the blueprint:
Playground's service worker fetches core static files from
playground.wordpress.net, and its CDN sometimes answers with a "Checking
your browser..." page (WordPress/wordpress-playground#4419). To test
blueprint changes before pushing: paste the JSON after
`https://playground.wordpress.net/?storage=none#` (URL-encoded) in a browser
(`storage=none` forces a fresh boot instead of restoring your last
playground). After the first sync that includes it, a committer must flip
the "Live Preview" toggle on the plugin page once to enable the button for
visitors.

The workflow is manual-only on purpose. It used to auto-run whenever
readme.txt or `.wordpress-org/**` changed on `main`, but that trigger also
fired during release prep: §4 step 3 pushes the bumped readme (new `Stable
tag`, new changelog) to `main` *before* the GitHub Release is published, so
wp.org's trunk readme briefly advertised a version whose SVN tag didn't
exist yet. Since releases ship the readme and assets anyway, the only job
left for this workflow is deliberate out-of-band updates — and those are a
one-click manual run.

The workflow runs the 10up asset-update action with `IGNORE_OTHER_FILES:
true`, meaning it commits ONLY readme.txt and the assets — every other
difference between the repo and SVN trunk is deliberately ignored. This is
required, not optional: built files (`.min.js`, `blocks/*/build/`) are
gitignored, so from this workflow's plain checkout the trunk always looks
"modified", and without the flag the action refuses to deploy anything.
Trunk code is only ever updated by the release deploy workflow, which does
run the build.

## 8. Manual SVN fallback (emergency only)

If GitHub Actions is down or the pipeline is broken and a release can't
wait, deploy by hand from an SVN checkout of the plugin
(`<svn-checkout>` below) — treat it as
fallback-only; **never** edit trunk there day-to-day (the next CI deploy
rsyncs over trunk with deletion, discarding anything local).

```bash
cd <svn-checkout>
svn update                       # sync the working copy first
# Build the exact file set locally:
cd <repo> && npm run build && node scripts/package.js --keep
# Mirror build/typography-stylist/* into the SVN trunk/ directory
# (copy over, then delete any trunk files not present in the staging dir)
svn status                       # review; svn add / svn rm as needed
svn commit -m "Release X.Y.Z"
svn copy https://plugins.svn.wordpress.org/typography-stylist/trunk \
         https://plugins.svn.wordpress.org/typography-stylist/tags/X.Y.Z \
         -m "Tagging version X.Y.Z"
```

Afterwards, create the matching GitHub Release (tag `vX.Y.Z`) anyway so
history stays consistent — but only after temporarily disabling the deploy
workflow or being comfortable with it re-deploying the same version
(re-deploying the same content is harmless; SVN just sees no changes, though
the tag copy will fail if the tag already exists — that's fine, the release
is already out).

## 9. On-demand builds (and why there's no nightly)

Need an installable zip from any branch without cutting a release?
**Actions → CI → Run workflow** (pick the branch) → download the
`typography-stylist-<sha>` artifact. Locally, `npm run package` produces the
same zip (add `--keep` to inspect the staged files in
`build/typography-stylist/`).

There is deliberately no scheduled nightly build: a nightly with no
consumers is CI noise, and the on-demand button plus `-beta.N` pre-releases
cover every real "give someone a build" case with better traceability.

### The weekly compatibility run is not a nightly build

`.github/workflows/compat.yml` (#189) does run on a schedule, once a week
(Mondays 05:23 UTC) and on demand (**Actions → Compatibility → Run
workflow**). It is not the nightly rejected above, for two reasons:

- **It builds nothing for anyone.** It produces no zip. It runs tests only:
  Jest after upgrading every installed `@wordpress/*` package to its latest
  version, and the Playwright E2E suite in `wp-env` with WordPress trunk
  (the nightly build) and the latest Gutenberg plugin.
- **Its inputs change between runs.** The push and pull request CI installs
  from the lockfiles, so a scheduled run of it would test the same thing
  every time and find nothing. This run tests against what WordPress and
  Gutenberg will ship next, which changes every day, so a failure means
  something upstream moved: an unstable editor API the plugin uses
  (`__unstableSplitSelection` through the `splitting` support,
  `__experimentalTextAlign`, the iframed canvas) or a new package release.
  Weekly is enough to find that before a WordPress release.

It never runs on push or pull request, so it adds no pull request check and
cannot block a merge, and the CI workflow and its lockfiles are unchanged.
A failed scheduled run sends the usual GitHub Actions failure email to the
user who last changed its `cron` line; the Playwright report is attached to
the run. GitHub disables scheduled workflows in a public repository after
60 days with no repository activity, without a warning: after a pause in
development, re-enable it in the Actions tab.

The CI workflow (`.github/workflows/ci.yml`) runs the same suite in
`wp-env` on the stable WordPress, on each pull request to `main` and each
push to `main` (#373). That job is a pull request check.

Jest cannot see every break: of the editor packages the source imports,
`@wordpress/block-editor` is mocked in the unit tests and `blocks`,
`components`, `data` and `rich-text` are not installed at all (WordPress
provides them at runtime), so an API change there shows only in the E2E job.

## 10. Zip parity note

The zip attached to a GitHub Release and the zip wp.org serves are
**content-identical but not byte-identical**: wp.org builds its own archive
server-side from `tags/X.Y.Z` (different timestamps/ordering/compression).
If you ever need to compare them, unzip both and diff the trees — don't diff
the archives.

## Future work

- **Real 2x banner**: `.wordpress-org/banner-1544x500.png` is currently a
  copy of the 772×250 file, not a true retina banner — regenerate from
  source art when convenient.
