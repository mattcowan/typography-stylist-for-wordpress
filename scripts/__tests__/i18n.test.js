/**
 * scripts/i18n.js makes the catalog files (#374).
 *
 * The tests run each command on a small plugin in a temporary folder, with a
 * function in place of WP-CLI, because CI has no WP-CLI. They show which
 * files and arguments WP-CLI gets, and that an error changes nothing.
 */
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const { spawnSync } = require( 'child_process' );
const { run } = require( '../i18n' );
const { CATALOGS, languagesFolder, jsonFileName } = require( '../i18n-catalogs' );

const PLUGIN = path.resolve( __dirname, '../..' );
const [ CORE, GLYPHS ] = CATALOGS;
const BUILT = 'blocks/typography-stylist/build/index.js';
// Two real .mo files with different entries
const [ NEW_MO, OLD_MO ] = [ 'languages/typography-stylist-fr_FR.mo', 'variable-fonts/languages/typost-variable-fonts-fr_FR.mo' ].map( ( file ) => fs.readFileSync( path.join( PLUGIN, file ) ) );

const po = ( ...references ) => `msgid ""
msgstr ""
"Project-Id-Version: Typography Stylist 1.0.0\\n"
"Language: fr_FR\\n"

${ references.map( ( reference ) => `#: ${ reference }\n` ).join( '' ) }msgid "Text 1.0.0"
msgstr "Texte 1.0.0"
`;
const json = ( text, generator = 'WP-CLI/2.12.0' ) => JSON.stringify( { generator, locale_data: { messages: { Text: [ text ] } } } );

let root;
let lines;

/**
 * Write files into the small plugin.
 *
 * @param {Object<string, string|Buffer>} list Contents by path.
 */
function write( list ) {
	Object.keys( list ).forEach( ( file ) => {
		fs.mkdirSync( path.dirname( path.join( root, file ) ), { recursive: true } );
		fs.writeFileSync( path.join( root, file ), list[ file ] );
	} );
}

/**
 * Every file below a folder.
 *
 * @param {string} folder The folder.
 * @return {Object<string, string>} Contents by path, with `/`.
 */
function tree( folder ) {
	const found = {};
	fs.readdirSync( folder, { recursive: true, withFileTypes: true } ).filter( ( entry ) => entry.isFile() ).forEach( ( entry ) => {
		const file = path.join( entry.parentPath || entry.path, entry.name );
		found[ path.relative( folder, file ).split( path.sep ).join( '/' ) ] = fs.readFileSync( file, 'latin1' );
	} );
	return found;
}

/**
 * A function in place of WP-CLI.
 *
 * @param {Object<string, Function>} commands What each `wp i18n` command
 *                                            does: ( domain, cwd, args ).
 * @return {Function} It has the calls in `calls` and the temporary folder in
 *                    `cwd`.
 */
function fakeWp( commands ) {
	const wp = ( args, cwd ) => {
		wp.cwd = cwd;
		if ( args[ 0 ] === '--version' ) {
			return 'WP-CLI 2.12.0\n';
		}
		wp.calls.push( args );
		return commands[ args[ 1 ] ]( args[ 2 ], cwd, args ) || '';
	};
	wp.calls = [];
	return wp;
}

const start = ( name, wp ) => run( name, { root, wp, out: ( line ) => lines.push( line ) } );

// make-json on the small plugin: one file for each script that the map gives
const makeJson = ( text = 'Texte' ) => ( domain, cwd ) => {
	const map = JSON.parse( fs.readFileSync( path.join( cwd, `${ domain }-map.json` ), 'utf8' ) );
	const catalog = CATALOGS.find( ( item ) => item.domain === domain );
	fs.mkdirSync( path.join( cwd, `${ domain }-out` ) );
	const source = fs.readFileSync( path.join( cwd, domain, `${ domain }-fr_FR.po` ), 'utf8' );
	[ ...source.matchAll( /^#: (\S+\.js):/gm ) ].flatMap( ( match ) => map[ match[ 1 ] ] ).forEach( ( script ) => {
		fs.writeFileSync( path.join( cwd, `${ domain }-out`, jsonFileName( catalog, 'fr_FR', script ) ), json( text ) );
	} );
};
const makeMo = ( domain, cwd ) => {
	fs.mkdirSync( path.join( cwd, `${ domain }-out` ) );
	fs.writeFileSync( path.join( cwd, `${ domain }-out`, `${ domain }-fr_FR.mo` ), NEW_MO );
};

beforeEach( () => {
	lines = [];
	root = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-i18n-test-' ) );
	write( {
		'.distignore': '__tests__\n/private\n',
		'package.json': '{ "version": "9.8.7" }',
		'typography-stylist.php': '<?php\n',
		'private/notes.php': '<?php\n',
		'assets/js/block-editor.js': "require( './inline-editor/one' );\n",
		'assets/js/block-editor.min.js': '',
		'assets/js/inline-editor/one.js': "require( '../shared' );\n",
		'assets/js/shared.js': '',
		'assets/js/admin.js': '',
		'assets/js/__tests__/one.test.js': '',
		'blocks/typography-stylist/block.json': '{}',
		'blocks/typography-stylist/index.js': "import '../../assets/js/shared';\nimport './edit';\n",
		'blocks/typography-stylist/edit.js': '',
		[ BUILT ]: '',
		'glyphs-panel/glyphs-panel.php': '<?php\n',
		'glyphs-panel/assets/js/admin.js': '',
		'glyphs-panel/assets/js/vendor/library.js': '',
	} );
	CATALOGS.forEach( ( catalog ) => write( {
		[ `${ languagesFolder( catalog ) }/${ catalog.domain }.pot` ]: po(),
		[ `${ languagesFolder( catalog ) }/${ catalog.domain }-fr_FR.po` ]: po(),
	} ) );
} );

afterEach( () => {
	fs.rmSync( root, { recursive: true, force: true } );
} );

describe( 'an error changes no file', () => {
	const old = () => write( {
		'languages/typography-stylist-fr_FR.mo': OLD_MO,
		[ `languages/${ jsonFileName( CORE, 'fr_FR', 'gone.js' ) }`]: json( 'Texte' ),
		'languages/typography-stylist-fr_FR.po': po( 'assets/js/block-editor.js:1' ),
	} );
	const failLast = ( command ) => ( domain, cwd, args ) => {
		if ( domain === CATALOGS[ CATALOGS.length - 1 ].domain ) {
			throw new Error( 'planted' );
		}
		return command( domain, cwd, args );
	};
	const makePot = ( domain, cwd ) => fs.writeFileSync( path.join( cwd, `${ domain }.pot` ), 'msgid "New"\n' );

	test.each( [
		[ 'pot', { 'make-pot': failLast( makePot ) }, 'planted' ],
		[ 'mo', { 'make-mo': failLast( makeMo ) }, 'planted' ],
		[ 'json', { 'make-json': failLast( makeJson() ) }, 'planted' ],
		[ 'json', { 'make-json': ( domain, cwd ) => fs.mkdirSync( path.join( cwd, `${ domain }-out` ) ) }, 'WP-CLI made other .json files for typography-stylist than WordPress loads.' ],
		[ 'pot', { 'make-pot': ( domain, cwd ) => makePot( domain, cwd ) || 'Debug (make-pot): Could not parse file a.js: Unexpected token' }, 'WP-CLI left out strings of typography-stylist:\nCould not parse file a.js' ],
	] )( '%s: %#', ( name, commands, message ) => {
		old();
		const before = tree( root );
		const wp = fakeWp( commands );
		expect( () => start( name, wp ) ).toThrow( message );
		expect( () => start( name, wp ) ).toThrow( 'No file was changed.' );
		expect( tree( root ) ).toEqual( before );
		expect( lines ).toEqual( [] );
		expect( fs.existsSync( wp.cwd ) ).toBe( false );
	} );

	test( 'WP-CLI is not on the PATH', () => {
		const result = spawnSync( process.execPath, [ path.join( PLUGIN, 'scripts/i18n.js' ), 'mo' ], {
			encoding: 'utf8',
			env: { ...process.env, PATH: root, Path: root },
		} );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( 'WP-CLI was not found' );
		expect( result.stderr ).toContain( 'No file was changed.' );
		expect( result.stdout ).toBe( '' );
	} );
} );

describe( 'pot', () => {
	test( 'gives WP-CLI the files of each catalog, and no other file', () => {
		const wp = fakeWp( { 'make-pot': ( domain, cwd ) => {
			sources[ domain ] = Object.keys( tree( path.join( cwd, domain ) ) ).sort();
			fs.writeFileSync( path.join( cwd, `${ domain }.pot` ), po() );
		} } );
		const sources = {};
		start( 'pot', wp );
		expect( sources[ CORE.domain ] ).toEqual( [
			'assets/js/admin.js',
			'assets/js/block-editor.js',
			'assets/js/inline-editor/one.js',
			'assets/js/shared.js',
			'blocks/typography-stylist/block.json',
			BUILT,
			'typography-stylist.php',
		] );
		expect( sources[ GLYPHS.domain ] ).toEqual( [ 'assets/js/admin.js', 'glyphs-panel.php' ] );
		expect( wp.calls ).toHaveLength( CATALOGS.length );
		wp.calls.forEach( ( args ) => expect( args ).toEqual( expect.arrayContaining( [ '--slug=typography-stylist', `--domain=${ args[ 2 ] }` ] ) ) );
	} );

	test( 'leaves a template as it is when only its creation date, year or WP-CLI version is new', () => {
		const dated = ( date, text ) => `# Copyright (C) ${ date === 'old' ? 2026 : 2027 } Name\nmsgid ""\nmsgstr ""\n"POT-Creation-Date: ${ date }\\n"\n"X-Generator: WP-CLI ${ date }\\n"\n\nmsgid "${ text }"\nmsgstr ""\n`;
		// With the line ends of a Windows working copy
		write( { 'languages/typography-stylist.pot': dated( 'old', 'A' ).replace( /\n/g, '\r\n' ), 'glyphs-panel/languages/typost-glyphs-panel.pot': dated( 'old', 'B' ) } );
		start( 'pot', fakeWp( { 'make-pot': ( domain, cwd ) => fs.writeFileSync( path.join( cwd, `${ domain }.pot` ), dated( 'new', 'A' ) ) } ) );
		expect( tree( root )[ 'languages/typography-stylist.pot' ] ).toContain( 'Date: old' );
		expect( tree( root )[ 'glyphs-panel/languages/typost-glyphs-panel.pot' ] ).toBe( dated( 'new', 'A' ) );
		expect( lines.slice( 0, 2 ) ).toEqual( [ 'no change  languages/typography-stylist.pot', 'updated    glyphs-panel/languages/typost-glyphs-panel.pot' ] );
	} );

	test( 'stops when the block is not built', () => {
		fs.unlinkSync( path.join( root, BUILT ) );
		expect( () => start( 'pot', fakeWp( {} ) ) ).toThrow( 'Use "npm run i18n:pot", which builds the block first.' );
	} );
} );

test( 'mo writes the files that have new content', () => {
	write( { 'languages/typography-stylist-fr_FR.mo': OLD_MO, 'glyphs-panel/languages/typost-glyphs-panel-fr_FR.mo': NEW_MO } );
	start( 'mo', fakeWp( { 'make-mo': makeMo } ) );
	expect( lines ).toEqual( [
		'updated    languages/typography-stylist-fr_FR.mo',
		'no change  glyphs-panel/languages/typost-glyphs-panel-fr_FR.mo',
		'new        variable-fonts/languages/typost-variable-fonts-fr_FR.mo',
		'new        paragraph-styles/languages/typost-paragraph-styles-fr_FR.mo',
	] );
	expect( fs.readFileSync( path.join( root, 'languages/typography-stylist-fr_FR.mo' ) ).equals( NEW_MO ) ).toBe( true );
} );

describe( 'json', () => {
	test( 'names each file for the script that WordPress loads, and removes a file that no script loads', () => {
		const name = ( catalog, script ) => `${ languagesFolder( catalog ) }/${ jsonFileName( catalog, 'fr_FR', script ) }`;
		const gone = name( CORE, 'assets/js/gone.js' );
		const glyphs = name( GLYPHS, 'glyphs-panel/assets/js/admin.js' );
		write( {
			'languages/typography-stylist-fr_FR.po': po( 'typography-stylist.php:1', 'assets/js/inline-editor/one.js:1' ),
			'glyphs-panel/languages/typost-glyphs-panel-fr_FR.po': po( 'assets/js/admin.js:1' ),
			[ gone ]: json( 'Texte' ),
			// Made by another tool, with the same translations
			[ glyphs ]: json( 'Texte', 'other' ),
		} );
		const wp = fakeWp( { 'make-json': makeJson() } );
		start( 'json', wp );
		expect( lines ).toEqual( [
			`new        ${ name( CORE, 'assets/js/block-editor.js' ) }`,
			`removed    ${ gone } (no script loads it)`,
			`no change  ${ glyphs }`,
		] );
		expect( fs.existsSync( path.join( root, gone ) ) ).toBe( false );
		expect( tree( root )[ glyphs ] ).toContain( 'other' );
		wp.calls.forEach( ( args ) => expect( args ).toEqual( expect.arrayContaining( [ '--no-purge', `--domain=${ args[ 2 ] }`, `--use-map=${ args[ 2 ] }-map.json` ] ) ) );
	} );

	test( 'replaces a file that a merge left with conflict markers', () => {
		const file = `languages/${ jsonFileName( CORE, 'fr_FR', 'assets/js/block-editor.js' ) }`;
		write( {
			'languages/typography-stylist-fr_FR.po': po( 'assets/js/block-editor.js:1' ),
			[ file ]: `<<<<<<< HEAD\n${ json( 'A' ) }\n=======\n${ json( 'B' ) }\n>>>>>>> main\n`,
		} );
		start( 'json', fakeWp( { 'make-json': makeJson() } ) );
		expect( lines ).toEqual( [ `updated    ${ file }` ] );
		expect( tree( root )[ file ] ).toBe( json( 'Texte' ) );
	} );

	test( 'puts the strings of a shared module into both scripts', () => {
		write( { 'languages/typography-stylist-fr_FR.po': po( 'assets/js/shared.js:1' ) } );
		start( 'json', fakeWp( { 'make-json': makeJson() } ) );
		expect( lines.map( ( line ) => line.slice( 11 ) ).sort() ).toEqual(
			[ 'assets/js/block-editor.js', BUILT ].map( ( script ) => `languages/${ jsonFileName( CORE, 'fr_FR', script ) }` ).sort()
		);
	} );

	test( 'stops on a reference that make-json would leave out', () => {
		write( { 'languages/typography-stylist-fr_FR.po': po( 'assets/js/gone.js:12' ) } );
		expect( () => start( 'json', fakeWp( {} ) ) ).toThrow( /^languages\/typography-stylist-fr_FR\.po:7 has the reference assets\/js\/gone\.js, which is not a JavaScript file of this catalog\./ );
	} );
} );

describe( 'version', () => {
	test( 'changes only the header, and keeps the line ends', () => {
		const file = 'languages/typography-stylist-fr_FR.po';
		write( { [ file ]: po().replace( /\n/g, '\r\n' ), 'glyphs-panel/languages/typost-glyphs-panel.pot': 'msgid ""\nmsgstr ""\n"Project-Id-Version: \\n"\n' } );
		const before = tree( root );
		// It needs no WP-CLI
		start( 'version', () => {
			throw new Error( 'planted' );
		} );
		const after = tree( root );
		expect( after[ file ] ).toBe( before[ file ].replace( 'Typography Stylist 1.0.0', 'Typography Stylist 9.8.7' ) );
		expect( Object.keys( after ).filter( ( name ) => after[ name ] !== before[ name ] ).sort() ).toEqual( [
			'glyphs-panel/languages/typost-glyphs-panel-fr_FR.po',
			file,
			'languages/typography-stylist.pot',
			'paragraph-styles/languages/typost-paragraph-styles-fr_FR.po',
			'variable-fonts/languages/typost-variable-fonts-fr_FR.po',
		] );
	} );

	test( 'stops when a .po file does not have the header', () => {
		write( { 'glyphs-panel/languages/typost-glyphs-panel-fr_FR.po': 'msgid ""\nmsgstr ""\n' } );
		const before = tree( root );
		expect( () => start( 'version' ) ).toThrow( 'glyphs-panel/languages/typost-glyphs-panel-fr_FR.po has no header' );
		expect( tree( root ) ).toEqual( before );
	} );
} );
