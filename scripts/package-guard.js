/**
 * Which files the packaged zip may contain, beyond what .distignore decides
 * (#390).
 *
 * A file in the zip must be tracked by git, or be in a build output path. A
 * file that git does not track and that is not in such a path is local: a
 * notes file, a helper script, a stale copy of a deleted folder. A zip made
 * on a developer's computer would ship it. (A root .env.local never gets
 * here: .distignore excludes it.) The check reads
 * the path only, not who wrote the file: a stale .min.js left in assets/js/
 * after its source was deleted still passes. `npm run package` builds first,
 * which rewrites every file the build makes.
 *
 * The release workflows package a fresh checkout, so for them every file is
 * tracked or built. scripts/package.js uses this to refuse the other case.
 *
 * It also lists the paths that ship (collectShipPaths()), so that
 * scripts/package.js can refuse a symbolic link (#601).
 */
const { execFileSync } = require( 'child_process' );
const fs = require( 'fs' );
const path = require( 'path' );
const ignore = require( 'ignore' );

/**
 * The build outputs that ship, anchored to the folders that `npm run build`
 * writes (gitignore syntax; `*` does not cross a `/`). They are gitignored,
 * so git does not track them: .gitignore matches each one with a wider rule
 * (`*.min.js`, `*.min.css` and the block build folder rule). A `.min.js` file in any
 * other folder is not a build output and is refused. wp-scripts empties
 * blocks/typography-stylist/build/ on each build, so the whole folder is
 * build output.
 */
const BUILD_OUTPUT_PATTERNS = [
	'/assets/js/*.min.js',
	'/assets/css/*.min.css',
	'/blocks/typography-stylist/build/',
];

const buildOutputs = ignore().add( BUILD_OUTPUT_PATTERNS );

/**
 * Whether a path is in a build output path (BUILD_OUTPUT_PATTERNS). Reads
 * the path only, not whether the build wrote the file.
 *
 * @param {string} rel Path relative to the plugin root, with forward slashes
 * @return {boolean} True when the path matches a build output pattern
 */
function isBuildOutput( rel ) {
	return buildOutputs.ignores( rel );
}

/**
 * The files that git tracks under a folder.
 *
 * @param {string} rootDir The plugin root (a git checkout or worktree)
 * @return {Set<string>} Paths relative to rootDir, with forward slashes
 * @throws {Error} When git cannot list the files (no git, or not a checkout)
 */
function listTrackedFiles( rootDir ) {
	const out = execFileSync( 'git', [ '-C', rootDir, 'ls-files', '-z' ], {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
		stdio: [ 'ignore', 'pipe', 'pipe' ],
	} );
	return new Set( out.split( '\0' ).filter( Boolean ) );
}

/**
 * The files that must not ship: not tracked by git, and not a build output.
 *
 * @param {string[]}    files   Paths the zip would contain, relative to the root
 * @param {Set<string>} tracked Paths git tracks (listTrackedFiles())
 * @return {string[]} The paths to refuse, in the order given
 */
function findUnshippableFiles( files, tracked ) {
	return files.filter( ( rel ) => ! tracked.has( rel ) && ! isBuildOutput( rel ) );
}

/**
 * Every path under a folder that .distignore does not exclude, split into
 * files and symbolic links (#601).
 *
 * A symbolic link (a Windows junction too) is neither a file nor a folder
 * here. fs.copyFileSync() copies the file that a link points to, which can
 * be outside the repository, and git tracks a link as a link, so the
 * tracked-file check accepts it. scripts/package.js stops when this lists a
 * link. A link at an excluded path is skipped like any excluded path: in a
 * worktree, node_modules/ and vendor/ are often junctions. The target of a
 * link is not read, so both the path and the folder form of its path are
 * tested against .distignore, as for a folder.
 *
 * @param {string} rootDir The plugin root
 * @param {Object} ig      An `ignore` instance that holds the .distignore rules
 * @return {{files: string[], links: string[]}} Paths relative to rootDir, with forward slashes
 */
function collectShipPaths( rootDir, ig ) {
	const files = [];
	const links = [];
	const walk = ( absDir, relBase ) => {
		const entries = fs.readdirSync( absDir, { withFileTypes: true } );
		for ( const entry of entries ) {
			const rel = relBase ? `${ relBase }/${ entry.name }` : entry.name;
			const excluded = ig.ignores( rel ) || ig.ignores( `${ rel }/` );
			if ( entry.isSymbolicLink() ) {
				if ( ! excluded ) {
					links.push( rel );
				}
			} else if ( entry.isDirectory() ) {
				if ( ! excluded ) {
					walk( path.join( absDir, entry.name ), rel );
				}
			} else if ( ! ig.ignores( rel ) ) {
				files.push( rel );
			}
		}
	};
	walk( rootDir, '' );
	return { files, links };
}

module.exports = {
	BUILD_OUTPUT_PATTERNS,
	isBuildOutput,
	listTrackedFiles,
	findUnshippableFiles,
	collectShipPaths,
};
