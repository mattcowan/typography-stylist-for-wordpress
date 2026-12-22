/**
 * What the packaged zip may contain (#390).
 *
 * 1. Every root file or pattern that .gitignore lists is excluded by
 *    .distignore too, except the build outputs, which are gitignored and must
 *    ship. A local file that git ignores (an .env.local with a password, a
 *    clear-cache.php helper) then never reaches a zip made on a developer's
 *    computer.
 * 2. scripts/package.js refuses a file that git does not track, unless it is
 *    in a build output path (findUnshippableFiles()). This also catches a file that
 *    .gitignore does not list, such as a stale copy of a deleted folder.
 * 3. scripts/package.js refuses a symbolic link at a path that ships, because
 *    copying it copies the file it points to (collectShipPaths(), #601). The
 *    script itself runs on a temporary project, with and without a link.
 */
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const { spawnSync } = require( 'child_process' );
const ignore = require( 'ignore' );
const {
	BUILD_OUTPUT_PATTERNS,
	isBuildOutput,
	findUnshippableFiles,
	collectShipPaths,
} = require( '../package-guard' );

const root = path.join( __dirname, '..', '..' );

/**
 * Whether .distignore keeps a path out of the zip: the path itself or one of
 * its parent folders is excluded, as package.js prunes folders on its walk.
 *
 * @param {Object} ig  An `ignore` instance loaded with .distignore
 * @param {string} rel Path relative to the plugin root, with forward slashes
 * @return {boolean} True when the path does not ship
 */
function distExcludes( ig, rel ) {
	const parts = rel.split( '/' );
	for ( let i = 1; i < parts.length; i++ ) {
		const dir = parts.slice( 0, i ).join( '/' );
		if ( ig.ignores( dir ) || ig.ignores( `${ dir }/` ) ) {
			return true;
		}
	}
	return ig.ignores( rel );
}

/**
 * A path at the plugin root that a .gitignore rule matches: `*` becomes a
 * name, and a folder rule gets a file inside it.
 *
 * @param {string} rule One .gitignore rule
 * @return {string} A sample path
 */
function samplePath( rule ) {
	let sample = rule.replace( /^\//, '' ).replace( /\*\*?/g, 'sample' );
	if ( sample.endsWith( '/' ) ) {
		sample += 'file.txt';
	}
	return sample;
}

/**
 * The rules of an ignore file, without comments, blank lines and negations.
 *
 * @param {string} file Path of the ignore file
 * @return {string[]} The rules
 */
function readRules( file ) {
	return fs
		.readFileSync( file, 'utf8' )
		.split( /\r?\n/ )
		.map( ( line ) => line.trim() )
		.filter( ( line ) => line && ! line.startsWith( '#' ) && ! line.startsWith( '!' ) );
}

/**
 * The .gitignore rules that match the build outputs. They are wider than
 * BUILD_OUTPUT_PATTERNS (any folder), so they are compared separately.
 */
const BUILD_GITIGNORE_RULES = [ '*.min.js', '*.min.css', 'blocks/*/build/' ];

describe( '.distignore excludes what .gitignore lists (#390)', () => {
	const ig = ignore().add( fs.readFileSync( path.join( root, '.distignore' ), 'utf8' ) );
	const rules = readRules( path.join( root, '.gitignore' ) );

	it( 'reads the rules of .gitignore', () => {
		// Control: the comparison below proves nothing if no rule is read.
		expect( rules ).toEqual( expect.arrayContaining( [ '.env', '/private/', '*.min.js' ] ) );
	} );

	it.each( rules )( '.gitignore rule %s is excluded from the zip or is a build output', ( rule ) => {
		const sample = samplePath( rule );
		if ( BUILD_GITIGNORE_RULES.includes( rule ) ) {
			return;
		}
		expect( { rule, sample, excluded: distExcludes( ig, sample ) } ).toEqual( {
			rule,
			sample,
			excluded: true,
		} );
	} );

	it( 'finds a rule that .distignore does not cover', () => {
		// Control: a planted gitignore rule must be reported.
		expect( distExcludes( ig, samplePath( 'planted-secret.ini' ) ) ).toBe( false );
	} );
} );

describe( 'isBuildOutput()', () => {
	it.each( [
		'assets/js/block-editor.min.js',
		'assets/css/frontend.min.css',
		'blocks/typography-stylist/build/index.js',
		'blocks/typography-stylist/build/index.asset.php',
	] )( 'accepts the build output %s', ( file ) => {
		expect( isBuildOutput( file ) ).toBe( true );
	} );

	it.each( [
		'.env.local',
		'clear-cache.php',
		'todo/notes.md',
		'assets/js/block-editor.js',
		'build/typography-stylist/readme.txt',
		// A .min file or a build folder where the build writes none
		'glyphs-panel/x.min.css',
		'paragraph-styles/assets/js/notes.min.js',
		'assets/js/sub/notes.min.js',
		'notes.min.js',
		'blocks/other/build/index.js',
	] )( 'rejects %s', ( file ) => {
		expect( isBuildOutput( file ) ).toBe( false );
	} );

	it( 'matches only files that a .gitignore build rule also matches', () => {
		const rules = readRules( path.join( root, '.gitignore' ) );
		BUILD_GITIGNORE_RULES.forEach( ( rule ) => {
			expect( rules ).toContain( rule );
		} );
		const gitignored = ignore().add( BUILD_GITIGNORE_RULES );
		BUILD_OUTPUT_PATTERNS.forEach( ( pattern ) => {
			const sample = samplePath( pattern );
			expect( { pattern, sample, built: isBuildOutput( sample ), gitignored: gitignored.ignores( sample ) } ).toEqual( {
				pattern,
				sample,
				built: true,
				gitignored: true,
			} );
		} );
	} );
} );

describe( 'findUnshippableFiles()', () => {
	const tracked = new Set( [ 'typography-stylist.php', 'readme.txt', 'assets/js/block-editor.js' ] );

	it( 'returns nothing when every file is tracked or built', () => {
		expect(
			findUnshippableFiles(
				[ 'typography-stylist.php', 'readme.txt', 'assets/js/block-editor.min.js', 'blocks/typography-stylist/build/index.js' ],
				tracked
			)
		).toEqual( [] );
	} );

	it( 'returns each file that git does not track and that is not in a build output path', () => {
		expect(
			findUnshippableFiles(
				[ 'readme.txt', '.env.local', 'todo/notes.md', 'assets/css/frontend.min.css' ],
				tracked
			)
		).toEqual( [ '.env.local', 'todo/notes.md' ] );
	} );

	it( 'returns nothing for an empty file list', () => {
		expect( findUnshippableFiles( [], tracked ) ).toEqual( [] );
	} );
} );

describe( 'collectShipPaths() (#601)', () => {
	let base;
	let outside;

	// A folder link is a junction on Windows (no special rights needed) and a
	// plain symbolic link elsewhere, where the type argument is ignored.
	const linkFolder = ( target, at ) => fs.symlinkSync( target, at, 'junction' );

	// Making a file link on Windows needs Developer Mode or admin rights.
	const canLinkFiles = ( () => {
		const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-link-probe-' ) );
		try {
			fs.writeFileSync( path.join( dir, 'target.txt' ), 'x' );
			fs.symlinkSync( path.join( dir, 'target.txt' ), path.join( dir, 'link.txt' ), 'file' );
			return true;
		} catch {
			return false;
		} finally {
			fs.rmSync( dir, { recursive: true, force: true } );
		}
	} )();

	const write = ( rel, content = 'x' ) => {
		const abs = path.join( base, ...rel.split( '/' ) );
		fs.mkdirSync( path.dirname( abs ), { recursive: true } );
		fs.writeFileSync( abs, content );
	};

	beforeEach( () => {
		base = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-ship-' ) );
		outside = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-outside-' ) );
		fs.writeFileSync( path.join( outside, 'secret.txt' ), 'not part of the plugin' );
		write( 'plugin.php' );
		write( 'assets/js/editor.js' );
		write( 'node_modules/pkg/index.js' );
		write( '.env.local' );
	} );

	afterEach( () => {
		// rmSync removes a link, not the folder it points to.
		fs.rmSync( base, { recursive: true, force: true } );
		fs.rmSync( outside, { recursive: true, force: true } );
	} );

	const rules = () => ignore().add( [ '/node_modules', '.env.local' ] );

	it( 'lists the files that ship and no link when the tree has none', () => {
		const { files, links } = collectShipPaths( base, rules() );
		expect( files.sort() ).toEqual( [ 'assets/js/editor.js', 'plugin.php' ] );
		expect( links ).toEqual( [] );
	} );

	it( 'lists a link to a folder outside the tree as a link, and does not walk into it', () => {
		linkFolder( outside, path.join( base, 'assets', 'shared' ) );
		const { files, links } = collectShipPaths( base, rules() );
		expect( links ).toEqual( [ 'assets/shared' ] );
		expect( files.sort() ).toEqual( [ 'assets/js/editor.js', 'plugin.php' ] );
	} );

	( canLinkFiles ? it : it.skip )( 'lists a link to a file as a link, not as a file', () => {
		fs.symlinkSync( path.join( outside, 'secret.txt' ), path.join( base, 'notes.txt' ), 'file' );
		const { files, links } = collectShipPaths( base, rules() );
		expect( links ).toEqual( [ 'notes.txt' ] );
		expect( files ).not.toContain( 'notes.txt' );
	} );

	it( 'skips a link at an excluded path, as a worktree links node_modules and vendor', () => {
		fs.rmSync( path.join( base, 'node_modules' ), { recursive: true, force: true } );
		linkFolder( outside, path.join( base, 'node_modules' ) );
		linkFolder( outside, path.join( base, 'vendor' ) );
		const ig = ignore().add( fs.readFileSync( path.join( root, '.distignore' ), 'utf8' ) );
		const { files, links } = collectShipPaths( base, ig );
		expect( links ).toEqual( [] );
		expect( files ).toContain( 'plugin.php' );
	} );
} );

/**
 * scripts/package.js reads its files relative to its own folder and ends with
 * process.exit(), so each test copies it into a temporary project that passes
 * the other preflights, and runs it as a child process.
 */
describe( 'scripts/package.js and a symbolic link (#601)', () => {
	const ZIP = 'typography-stylist.zip';
	const STAGED = path.join( 'build', 'typography-stylist' );
	// Each test starts git and node: seconds on a busy computer, and the
	// default limit is five.
	const LIMIT = 60000;
	let project;
	let outside;

	const linkFolder = ( rel ) =>
		fs.symlinkSync( outside, path.join( project, ...rel.split( '/' ) ), 'junction' );

	const inProject = ( rel ) => fs.existsSync( path.join( project, rel ) );

	const git = ( ...args ) => {
		const result = spawnSync( 'git', args, { cwd: project, encoding: 'utf8' } );
		if ( result.status !== 0 ) {
			throw new Error( `git ${ args.join( ' ' ) }: ${ result.stderr }` );
		}
		return result.stdout;
	};

	const runPackage = () => {
		const result = spawnSync(
			process.execPath,
			[ path.join( project, 'scripts', 'package.js' ), '--keep' ],
			{
				encoding: 'utf8',
				// The copied script finds its packages in this checkout. A linked
				// node_modules/ in the project is a link to `outside`, never to
				// the real folder, because the cleanup below deletes the project.
				env: { ...process.env, NODE_PATH: path.join( root, 'node_modules' ) },
			}
		);
		return { status: result.status, output: result.stdout + result.stderr };
	};

	beforeEach( () => {
		project = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-package-' ) );
		outside = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-outside-' ) );
		fs.writeFileSync( path.join( outside, 'secret.txt' ), 'not part of the plugin' );
		[ 'scripts/package.js', 'scripts/package-guard.js', '.distignore' ].forEach( ( rel ) => {
			fs.mkdirSync( path.dirname( path.join( project, rel ) ), { recursive: true } );
			fs.copyFileSync( path.join( root, rel ), path.join( project, rel ) );
		} );
		// The files that the other preflights of package.js ask for
		[
			'typography-stylist.php',
			'glyphs-panel/glyphs-panel.php',
			'glyphs-panel/assets/js/vendor/opentype.min.js',
			'glyphs-panel/assets/js/vendor/wawoff2/decompress_binding.js',
			'variable-fonts/variable-fonts.php',
			'paragraph-styles/paragraph-styles.php',
			'assets/js/block-editor.min.js',
			'blocks/typography-stylist/build/index.js',
		].forEach( ( rel ) => {
			fs.mkdirSync( path.dirname( path.join( project, rel ) ), { recursive: true } );
			fs.writeFileSync( path.join( project, rel ), '// fixture\n' );
		} );
		// package.js asks git for the tracked files; the index is enough, so
		// nothing is committed.
		git( 'init', '-q' );
		git( 'add', '-A' );
	}, LIMIT );

	afterEach( () => {
		// rmSync removes a link, not the folder it points to.
		fs.rmSync( project, { recursive: true, force: true } );
		fs.rmSync( outside, { recursive: true, force: true } );
	} );

	it.each( [ 'untracked', 'tracked' ] )( 'stops, names the link and makes no zip when a link would ship (%s)', ( kind ) => {
		linkFolder( 'assets/shared' );
		if ( kind === 'tracked' ) {
			// The case of #601: the tracked-file check accepts a tracked link
			git( 'add', '-A' );
			// Git for Windows tracks the files behind a junction instead
			if ( process.platform !== 'win32' ) {
				expect( git( 'ls-files', '-s', 'assets/shared' ) ).toMatch( /^120000 / );
			}
		}
		const { status, output } = runPackage();
		expect( output ).toContain( 'these paths are symbolic links' );
		expect( output ).toContain( '- assets/shared' );
		expect( status ).toBe( 1 );
		expect( inProject( ZIP ) ).toBe( false );
	}, LIMIT );

	it( 'packages the same tree without the link', () => {
		const { status, output } = runPackage();
		expect( { status, output } ).toEqual( { status: 0, output: expect.stringContaining( 'Packaging complete' ) } );
		expect( inProject( ZIP ) ).toBe( true );
		expect( inProject( path.join( STAGED, 'typography-stylist.php' ) ) ).toBe( true );
	}, LIMIT );

	it( 'packages when the only links are at excluded paths, and leaves them out', () => {
		linkFolder( 'node_modules' );
		linkFolder( 'vendor' );
		const { status, output } = runPackage();
		expect( { status, output } ).toEqual( { status: 0, output: expect.stringContaining( 'Packaging complete' ) } );
		expect( inProject( path.join( STAGED, 'typography-stylist.php' ) ) ).toBe( true );
		expect( inProject( path.join( STAGED, 'node_modules' ) ) ).toBe( false );
		expect( inProject( path.join( STAGED, 'vendor' ) ) ).toBe( false );
	}, LIMIT );
} );
