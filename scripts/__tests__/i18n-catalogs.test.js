/**
 * The committed translation catalogs match the code (#374).
 *
 * A string that is not in its catalog, or a .json file with a wrong name,
 * shows in English and no error says so. This test reads the source and the
 * committed files of the four catalogs (scripts/i18n-catalogs.js) and fails
 * when they do not agree:
 *
 * - checkTemplate(): each string in a translation function (PHP, JavaScript
 *   and JSX), in block.json and in the plugin header is in the .pot of the
 *   text domain, and each string of the .pot is in the code. A call whose
 *   text can be in no template fails too: a text that is not one literal
 *   string, a wrong text domain, or none.
 * - checkPo(): each .po has the same strings as its .pot.
 * - checkCompiled(): each .mo has the translations of its .po, and each
 *   .json those that its script needs.
 * - checkScripts(): each script that has strings is loaded with
 *   wp_set_script_translations() and has a .json file for each language, and
 *   each .json file has the name of a script that the plugin loads. The PHP
 *   code gives the list of the scripts, and the imports of the bundles say
 *   which script gets the strings of a source file.
 *
 * It needs no WP-CLI and no build, and it changes no file. The control tests
 * plant each kind of fault in copies in memory. The strings are read as
 * `wp i18n make-pot` reads them (scripts/i18n-source-strings.js).
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { project } = require( '../source-files' );
const {
	CATALOGS,
	BLOCK_SCRIPT,
	languagesFolder,
	templateFile,
	poFiles,
	codeFiles,
	templateSources,
	scriptsOfFiles,
	jsonMap,
	jsonFileName,
} = require( '../i18n-catalogs' );
const { parsePo, parseMo, entryKey } = require( '../i18n-formats' );
const { phpTokens, sourceStrings, translatedScripts } = require( '../i18n-source-strings' );

const ROOT = path.resolve( __dirname, '../..' );
const [ CORE, GLYPHS, VARIABLE, PARAGRAPH ] = CATALOGS;
const INLINE_SCRIPT = 'assets/js/block-editor.js';

const quote = ( text ) => JSON.stringify( text );
const isTranslated = ( entry ) => entry.msgstr.some( Boolean );

// Each file text is read once; a control test changes only a few files.
const memory = new Map();
const once = ( key, make ) => {
	if ( ! memory.has( key ) ) {
		memory.set( key, make() );
	}
	return memory.get( key );
};
const readEntries = ( file, files ) => {
	const text = files.read( file );
	return once( `entries ${ file }\n${ text }`, () => parsePo( text ).filter( ( entry ) => entry.msgid !== '' ) );
};

/**
 * The strings in the code of a catalog.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {{strings: Object[], problems: string[]}} The strings, each with
 *         its `file`, and the calls that no template can have.
 */
function codeStrings( catalog, files ) {
	const read = codeFiles( catalog, files ).map( ( file ) => {
		const text = files.read( file );
		return { file, ...once( `strings ${ file }\n${ text }`, () => sourceStrings( file, text, catalog.domain ) ) };
	} );
	return {
		strings: read.flatMap( ( { file, strings } ) => strings.map( ( string ) => ( { ...string, file } ) ) ),
		problems: read.flatMap( ( { problems } ) => problems ),
	};
}

function checkTemplate( catalog, files ) {
	const template = templateFile( catalog );
	const { strings, problems } = codeStrings( catalog, files );
	const entries = new Map( readEntries( template, files ).map( ( entry ) => [ entryKey( entry ), entry ] ) );
	const inCode = new Map();
	const found = [ ...problems ];
	strings.forEach( ( string ) => {
		const entry = entries.get( entryKey( string ) );
		inCode.set( entryKey( string ), [ ...( inCode.get( entryKey( string ) ) || [] ), string.msgidPlural ] );
		if ( ! entry ) {
			found.push( `${ string.where }: ${ quote( string.msgid ) } is not in ${ template }. Run "npm run i18n:pot", then add it to the .po files.` );
		} else if ( string.msgidPlural !== null && string.msgidPlural !== entry.msgidPlural ) {
			found.push( `${ string.where }: the plural ${ quote( string.msgidPlural ) } of ${ quote( string.msgid ) } is not in ${ template }. Run "npm run i18n:pot".` );
		}
	} );
	entries.forEach( ( entry, key ) => {
		const plurals = inCode.get( key );
		if ( ! plurals || ( entry.msgidPlural !== null && ! plurals.includes( entry.msgidPlural ) ) ) {
			found.push( `${ template }:${ entry.line }: ${ quote( plurals ? entry.msgidPlural : entry.msgid ) } is not in the code. Run "npm run i18n:pot", then remove it from the .po files.` );
		}
	} );
	return found;
}

function checkPo( catalog, files ) {
	const template = templateFile( catalog );
	const map = jsonMap( catalog, files );
	const id = ( { msgctxt, msgid, msgidPlural } ) => JSON.stringify( [ msgctxt, msgid, msgidPlural ] );
	const show = ( { msgctxt, msgid, msgidPlural } ) =>
		quote( msgid ) + ( msgidPlural === null ? '' : ` (plural ${ quote( msgidPlural ) })` ) + ( msgctxt === null ? '' : ` (msgctxt ${ quote( msgctxt ) })` );
	const inTemplate = readEntries( template, files );
	const found = [];
	[ template, ...poFiles( catalog, files ).map( ( { file } ) => file ) ].forEach( ( file ) => {
		const entries = readEntries( file, files );
		const ids = new Set( entries.map( id ) );
		const templateIds = new Set( inTemplate.map( id ) );
		inTemplate.filter( ( entry ) => ! ids.has( id( entry ) ) ).forEach( ( entry ) => {
			found.push( `${ file } does not have ${ show( entry ) }, which is at ${ template }:${ entry.line }.` );
		} );
		entries.filter( ( entry ) => ! templateIds.has( id( entry ) ) ).forEach( ( entry ) => {
			found.push( `${ file }:${ entry.line } has ${ show( entry ) }, which is not in ${ template }.` );
		} );
		const keys = entries.map( entryKey );
		entries.filter( ( entry, index ) => keys.indexOf( entryKey( entry ) ) !== index ).forEach( ( entry ) => {
			found.push( `${ file }:${ entry.line } has ${ show( entry ) } a second time.` );
		} );
		// "npm run i18n:json" stops on these
		entries.forEach( ( entry ) => {
			entry.references.filter( ( reference ) => reference.endsWith( '.js' ) && ! map[ reference ] ).forEach( ( reference ) => {
				found.push( `${ file }:${ entry.line } has the reference ${ reference }, which is not a JavaScript file of this catalog.` );
			} );
		} );
	} );
	return found;
}

/**
 * The strings that each script needs: its own, or those of the source files
 * that a bundler puts into it.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {Map<string, Object[]>} The strings of each script.
 */
function scriptStrings( catalog, files ) {
	const scripts = scriptsOfFiles( catalog, files );
	const found = new Map();
	codeStrings( catalog, files ).strings.forEach( ( string ) => {
		( scripts.get( string.file ) || [] ).forEach( ( script ) => {
			found.set( script, [ ...( found.get( script ) || [] ), string ] );
		} );
	} );
	return found;
}

function checkCompiled( catalog, files ) {
	const folder = languagesFolder( catalog );
	const scripts = scriptStrings( catalog, files );
	const found = [];
	poFiles( catalog, files ).forEach( ( { file, locale } ) => {
		const mo = file.replace( /\.po$/, '.mo' );
		if ( ! fs.existsSync( path.join( ROOT, mo ) ) ) {
			found.push( `${ mo } does not exist. Run "npm run i18n:mo".` );
			return;
		}
		// The header entry too: it has the version of the plugin
		const entries = parsePo( files.read( file ) ).filter( isTranslated );
		const compiled = parseMo( fs.readFileSync( path.join( ROOT, mo ) ) );
		const expected = new Map( entries.map( ( entry ) => [
			entryKey( entry ) + ( entry.msgidPlural === null ? '' : `\0${ entry.msgidPlural }` ),
			entry.msgstr.join( '\0' ),
		] ) );
		const old = [ ...expected ].filter( ( [ key, text ] ) => compiled.get( key ) !== text ).map( ( [ key ] ) => key );
		old.push( ...[ ...compiled.keys() ].filter( ( key ) => ! expected.has( key ) ) );
		if ( old.length ) {
			found.push( `${ mo } does not match its .po file: ${ old.map( quote ).join( ', ' ) }. Run "npm run i18n:mo".` );
		}

		const translations = new Map( entries.map( ( entry ) => [ entryKey( entry ), entry ] ) );
		scripts.forEach( ( strings, script ) => {
			const json = `${ folder }/${ jsonFileName( catalog, locale, script ) }`;
			if ( ! files.isFile( json ) ) {
				return; // checkScripts() reports it
			}
			const { messages } = JSON.parse( files.read( json ) ).locale_data;
			strings.forEach( ( string ) => {
				const entry = translations.get( entryKey( string ) );
				if ( entry && JSON.stringify( messages[ entryKey( string ) ] ) !== JSON.stringify( entry.msgstr ) ) {
					found.push( `${ json } (${ script }) does not have the translation of ${ quote( string.msgid ) } that ${ file }:${ entry.line } has. Check the "#:" lines of that entry, then run "npm run i18n:json".` );
				}
			} );
		} );
	} );
	return found;
}

function checkScripts( catalogs, files ) {
	const { scripts: loaded, problems: found } = translatedScripts( catalogs.flatMap( ( catalog ) => codeFiles( catalog, files ) ), files );
	catalogs.forEach( ( catalog ) => {
		const folder = languagesFolder( catalog );
		const locales = poFiles( catalog, files ).map( ( { locale } ) => locale );
		const mine = loaded.filter( ( item ) => item.domain === catalog.domain && item.folder === folder ).map( ( { script } ) => script );
		const names = files.list( folder ).map( ( { name } ) => name ).filter( ( name ) => name.endsWith( '.json' ) );

		scriptStrings( catalog, files ).forEach( ( strings, script ) => {
			if ( ! mine.includes( script ) ) {
				found.push( `${ strings[ 0 ].where }: ${ script } has translatable strings, but no wp_set_script_translations() loads the "${ catalog.domain }" translations of ${ folder }/ for it.` );
			}
			locales.map( ( locale ) => jsonFileName( catalog, locale, script ) ).filter( ( name ) => ! names.includes( name ) ).forEach( ( name ) => {
				found.push( `${ folder }/${ name } does not exist: WordPress looks for the strings of ${ script } there. Run "npm run i18n:json".` );
			} );
		} );
		const known = mine.flatMap( ( script ) => locales.map( ( locale ) => jsonFileName( catalog, locale, script ) ) );
		names.filter( ( name ) => ! known.includes( name ) ).forEach( ( name ) => {
			found.push( `${ folder }/${ name } has the name of no script that the plugin loads. Run "npm run i18n:json".` );
		} );
	} );
	loaded.filter( ( { domain, folder } ) => ! CATALOGS.some( ( catalog ) => catalog.domain === domain && languagesFolder( catalog ) === folder ) ).forEach( ( { where, domain, folder } ) => {
		found.push( `${ where }: no catalog has the text domain "${ domain }" in ${ folder }/.` );
	} );
	return found;
}

const files = project();

describe.each( CATALOGS )( 'the $domain catalog', ( catalog ) => {
	test( 'the reader finds strings in PHP and in JavaScript', () => {
		// A change in the code style must not empty the scan
		const { strings } = codeStrings( catalog, files );
		const from = ( extension ) => strings.filter( ( { file } ) => file.endsWith( extension ) ).length;
		expect( from( '.php' ) ).toBeGreaterThan( 5 );
		expect( from( '.js' ) ).toBeGreaterThan( 20 );
	} );

	test( 'the template has the strings of the code', () => {
		expect( checkTemplate( catalog, files ) ).toEqual( [] );
	} );

	test( 'each .po file has the strings of the template', () => {
		expect( poFiles( catalog, files ).map( ( { locale } ) => locale ) ).toEqual( expect.arrayContaining( [ 'es_ES', 'fr_FR' ] ) );
		expect( checkPo( catalog, files ) ).toEqual( [] );
	} );

	test( 'the .mo and .json files have the translations of the .po files', () => {
		expect( checkCompiled( catalog, files ) ).toEqual( [] );
	} );
} );

test( 'each script with strings has its .json files, and no other .json file is there', () => {
	expect( checkScripts( CATALOGS, files ) ).toEqual( [] );
} );

test( 'the PHP code gives the scripts that load translations', () => {
	const { scripts } = translatedScripts( CATALOGS.flatMap( ( catalog ) => codeFiles( catalog, files ) ), files );
	expect( scripts.map( ( { script } ) => script ) ).toEqual( expect.arrayContaining( [ INLINE_SCRIPT, BLOCK_SCRIPT, 'paragraph-styles/assets/js/lib/ps-utils.js' ] ) );
} );

describe( 'the files of a template', () => {
	test( 'the block strings come from the built script only', () => {
		const sources = templateSources( CORE, files );
		expect( sources.filter( ( file ) => file.startsWith( 'blocks/' ) ).sort() ).toEqual( [ 'blocks/typography-stylist/block.json', BLOCK_SCRIPT ] );
		// Controls: the list has the source of the inline editor, and the
		// block has source files to leave out
		expect( sources ).toEqual( expect.arrayContaining( [ 'typography-stylist.php', INLINE_SCRIPT, 'assets/js/inline-editor/modal-panels.js' ] ) );
		expect( codeFiles( CORE, files ) ).toEqual( expect.arrayContaining( [ 'blocks/typography-stylist/edit.js' ] ) );
	} );

	test( 'no test, development file, other catalog or compiled file is in the list', () => {
		CATALOGS.forEach( ( catalog ) => {
			const sources = templateSources( catalog, files ).filter( ( file ) => file !== BLOCK_SCRIPT );
			expect( sources.filter( ( file ) => /__(tests|mocks)__|(^|\/)(tests|scripts|docs|vendor|build|private)\/|\.min\.js$/.test( file ) ) ).toEqual( [] );
			CATALOGS.filter( ( other ) => other !== catalog && other.folder ).forEach( ( other ) => {
				expect( sources.filter( ( file ) => file.startsWith( `${ other.folder }/` ) ) ).toEqual( [] );
			} );
		} );
	} );
} );

describe( 'jsonMap()', () => {
	test( 'sends each file of the inline editor to the script that bundles it', () => {
		const map = jsonMap( CORE, files );
		const inline = files.list( 'assets/js/inline-editor' ).filter( ( { dir } ) => ! dir );
		expect( inline.length ).toBeGreaterThan( 5 );
		inline.forEach( ( { name } ) => {
			// The block loads some of them too (sanitize.js)
			expect( [ name, map[ `assets/js/inline-editor/${ name }` ] ] ).toEqual( [ name, expect.arrayContaining( [ 'assets/js/block-editor.min.js' ] ) ] );
		} );
		expect( map[ INLINE_SCRIPT ] ).toEqual( [ 'assets/js/block-editor.min.js' ] );
		expect( map[ BLOCK_SCRIPT ] ).toEqual( [ 'blocks/typography-stylist/build/index.min.js' ] );
		expect( map[ 'blocks/typography-stylist/edit.js' ] ).toEqual( [ 'blocks/typography-stylist/build/index.min.js' ] );
	} );

	test( 'sends a shared module to both scripts', () => {
		expect( jsonMap( CORE, files )[ 'assets/js/text-case.js' ] ).toEqual( [ 'assets/js/block-editor.min.js', 'blocks/typography-stylist/build/index.min.js' ] );
	} );

	test( 'gives the path from the plugin root for the files of a module', () => {
		expect( jsonMap( VARIABLE, files )[ 'assets/js/admin.js' ] ).toEqual( [ 'variable-fonts/assets/js/admin.min.js' ] );
	} );

	test( 'needs no change for a new file of the inline editor', () => {
		const planted = project( {
			'assets/js/inline-editor/planted.js': 'module.exports = 1;\n',
			[ INLINE_SCRIPT ]: `${ files.read( INLINE_SCRIPT ) }\nrequire( './inline-editor/planted' );\n`,
		} );
		expect( jsonMap( CORE, planted )[ 'assets/js/inline-editor/planted.js' ] ).toEqual( [ 'assets/js/block-editor.min.js' ] );
	} );
} );

describe( 'control: a planted fault of each kind fails', () => {
	// The faults that a plant causes. A real fault in the catalogs fails the
	// tests above, and not these tests too.
	const caused = ( check, what, planted ) => {
		const before = once( `faults ${ check.name } ${ [].concat( what ).map( ( { domain } ) => domain ) }`, () => check( what, files ) );
		return check( what, planted ).filter( ( fault ) => ! before.includes( fault ) );
	};
	const add = ( file, code ) => project( { [ file ]: `${ files.read( file ) }\n${ code }\n` } );
	const blocks = ( text ) => text.replace( /\r/g, '' ).split( /\n{2,}/ );
	const french = ( catalog ) => `${ languagesFolder( catalog ) }/${ catalog.domain }-fr_FR.po`;
	// Take the entry with a line out of a .po file
	const without = ( file, line ) => {
		const all = blocks( files.read( file ) );
		const rest = all.filter( ( block ) => ! block.split( '\n' ).includes( line ) );
		expect( rest ).toHaveLength( all.length - 1 );
		return project( { [ file ]: rest.join( '\n\n' ) } );
	};

	describe( 'a .po file', () => {
		test.each( [
			[ 'a singular entry', VARIABLE, 'msgid "Variable font axes"', '"Variable font axes"' ],
			[ 'a plural entry', GLYPHS, 'msgid "%d glyph"', '"%d glyph" (plural "%d glyphs")' ],
			[ 'an entry with msgctxt', CORE, 'msgctxt "block title"', '"Typography Stylist" (msgctxt "block title")' ],
		] )( 'without %s', ( name, catalog, line, shown ) => {
			expect( caused( checkPo, catalog, without( french( catalog ), line ) ) ).toEqual( [
				expect.stringContaining( `${ french( catalog ) } does not have ${ shown }, which is at ${ templateFile( catalog ) }:` ),
			] );
		} );

		test.each( [
			[ 'a singular entry', 'msgid "Planted"\nmsgstr "Planté"', '"Planted"' ],
			[ 'a plural entry', 'msgid "%d plant"\nmsgid_plural "%d plants"\nmsgstr[0] "a"\nmsgstr[1] "b"', '"%d plant" (plural "%d plants")' ],
			[ 'an entry with msgctxt', 'msgctxt "planted"\nmsgid "Variable font axes"\nmsgstr "Axes"', '"Variable font axes" (msgctxt "planted")' ],
		] )( 'with %s that the template does not have', ( name, entry, shown ) => {
			const file = french( VARIABLE );
			// With the line ends of a Windows working copy
			const planted = project( { [ file ]: `${ files.read( file ).trimEnd() }\n\n${ entry }\n`.replace( /\r?\n/g, '\r\n' ) } );
			expect( caused( checkPo, VARIABLE, planted ) ).toEqual( [ expect.stringContaining( `has ${ shown }, which is not in ${ templateFile( VARIABLE ) }.` ) ] );
		} );

		test( 'with another plural, a second copy of an entry, or a reference to a file that is gone', () => {
			const file = french( GLYPHS );
			const text = files.read( file );
			const change = ( from, to ) => {
				expect( text.split( from ) ).toHaveLength( 2 );
				return caused( checkPo, GLYPHS, project( { [ file ]: text.replace( from, to ) } ) );
			};
			expect( change( 'msgid_plural "%d glyphs"', 'msgid_plural "%d glyphes"' ) ).toHaveLength( 2 );
			const copy = blocks( text ).find( ( block ) => block.includes( 'msgid "Glyphs Toolbar Button"' ) );
			expect( caused( checkPo, GLYPHS, project( { [ file ]: `${ text.trimEnd() }\n\n${ copy }\n` } ) ) ).toEqual( [ expect.stringContaining( 'has "Glyphs Toolbar Button" a second time.' ) ] );
			expect( change( 'msgid "%d glyph"', '#: assets/js/gone.js:1\nmsgid "%d glyph"' ) ).toEqual( [ expect.stringContaining( 'has the reference assets/js/gone.js, which is not a JavaScript file of this catalog.' ) ] );
		} );

		test( 'with a translation that the .mo and .json files do not have', () => {
			const file = french( GLYPHS );
			const text = files.read( file );
			const entry = blocks( text ).find( ( block ) => block.includes( 'msgid "%d glyph"' ) );
			const found = caused( checkCompiled, GLYPHS, project( { [ file ]: text.replace( entry, entry.replace( /msgstr\[1\] ".*"/, 'msgstr[1] "%d changed"' ) ) } ) );
			expect( found[ 0 ] ).toContain( 'typost-glyphs-panel-fr_FR.mo does not match its .po file: "%d glyph\\u0000%d glyphs".' );
			expect( found[ 1 ] ).toContain( '(glyphs-panel/assets/js/glyphs-modal.js) does not have the translation of "%d glyph"' );
		} );
	} );

	describe( 'a new string in the code', () => {
		test.each( [
			[ 'core PHP', CORE, 'includes/available-features.php', "esc_html__( 'Planted string', 'typography-stylist' );" ],
			[ 'the PHP of a module', PARAGRAPH, 'paragraph-styles/includes/class-typost-ps-nested.php', "_e( 'Planted string', 'typost-paragraph-styles' );" ],
			[ 'the JavaScript of a module', VARIABLE, 'variable-fonts/assets/js/editor.js', "window.wp.i18n.__( 'Planted string', 'typost-variable-fonts' );" ],
			[ 'the JSX of the block', CORE, 'blocks/typography-stylist/edit.js', "const Planted = () => <p>{ __( 'Planted string', 'typography-stylist' ) }</p>;" ],
			[ 'the inline editor', CORE, 'assets/js/inline-editor/modal-chrome.js', "wp.i18n.__( 'Planted string', 'typography-stylist' );" ],
			[ 'a module that both editors share', CORE, 'assets/js/text-case.js', "wp.i18n._x( 'Planted string', 'planted', 'typography-stylist' );" ],
		] )( 'in %s', ( name, catalog, file, code ) => {
			expect( caused( checkTemplate, catalog, add( file, code ) ) ).toEqual( [
				expect.stringMatching( new RegExp( `^${ file }:\\d+: "Planted string" is not in ${ templateFile( catalog ) }\\.` ) ),
			] );
		} );

		test.each( [
			[ 'includes/available-features.php', "// __( 'Planted string', 'typography-stylist' );\n# __( 'Planted string', 'typography-stylist' );\n/* __( 'Planted string', 'typography-stylist' ); */\n$planted = '__( \"Planted string\", \"typography-stylist\" )';\n$object->__( 'Planted string', 'typography-stylist' );\n?>\n__( 'Planted string', 'typography-stylist' );" ],
			[ 'assets/js/inline-editor/modal-chrome.js', "// __( 'Planted string', 'typography-stylist' );\n/* __( 'Planted string', 'typography-stylist' ); */\nconst planted = '__( \"Planted string\", \"typography-stylist\" )';" ],
			[ 'blocks/typography-stylist/edit.js', "const Planted = () => <p>{ /* __( 'Planted string', 'typography-stylist' ) */ } __( 'Planted string', 'typography-stylist' )</p>;" ],
		] )( 'but not the same text in a comment, in a string or outside the code of %s', ( file, code ) => {
			expect( caused( checkTemplate, CORE, add( file, code ) ) ).toEqual( [] );
		} );

		test( 'a plural that the template does not have', () => {
			expect( caused( checkTemplate, VARIABLE, add( 'variable-fonts/assets/js/editor.js', "wp.i18n._n( 'Variable font axes', 'Planted plural', 2, 'typost-variable-fonts' );" ) ) ).toEqual( [
				expect.stringContaining( 'the plural "Planted plural" of "Variable font axes" is not in' ),
			] );
		} );

		test.each( [
			[ "__( 'Planted string', 'typography-stylist' );", '__( "Planted string" ) has the text domain "typography-stylist"; this folder uses "typost-variable-fonts"' ],
			[ "__( 'Planted string' );", '__( "Planted string" ) has the text domain null' ],
			[ "__( 'Planted ' + name, 'typost-variable-fonts' );", 'the text of __() is not one literal string' ],
			[ '__( `Planted ${ name }`, \'typost-variable-fonts\' );', 'the text of __() is not one literal string' ],
		] )( 'that no template can have: %s', ( code, problem ) => {
			expect( caused( checkTemplate, VARIABLE, add( 'variable-fonts/assets/js/editor.js', code ) ) ).toEqual( [ expect.stringContaining( problem ) ] );
		} );

		test( 'that no template can have, in PHP', () => {
			expect( caused( checkTemplate, VARIABLE, add( 'variable-fonts/variable-fonts.php', "__( 'Planted ' . $name, 'typost-variable-fonts' );\n__( \"Planted {$name}\", 'typost-variable-fonts' );" ) ) ).toEqual( [
				expect.stringContaining( 'the text of __() is not one literal string' ),
				expect.stringContaining( 'the text of __() is not one literal string' ),
			] );
		} );
	} );

	test( 'a string that is no longer in the code', () => {
		const file = 'variable-fonts/assets/js/editor.js';
		const string = codeStrings( VARIABLE, files ).strings.find( ( item ) => item.file === file );
		const planted = project( { [ file ]: files.read( file ).split( string.msgid ).join( 'Planted string' ) } );
		expect( caused( checkTemplate, VARIABLE, planted ) ).toEqual( [
			expect.stringContaining( '"Planted string" is not in' ),
			expect.stringContaining( `${ quote( string.msgid ) } is not in the code.` ),
		] );
	} );

	describe( 'the .json files', () => {
		test( 'a file with a wrong hash in its name', () => {
			const name = `variable-fonts/languages/${ jsonFileName( VARIABLE, 'fr_FR', 'variable-fonts/assets/js/admin.js' ) }`;
			// The hash of the path from the module folder, as make-json gives it without a map
			const wrong = `variable-fonts/languages/${ jsonFileName( VARIABLE, 'fr_FR', 'assets/js/admin.js' ) }`;
			expect( caused( checkScripts, [ VARIABLE ], project( { [ name ]: null, [ wrong ]: files.read( name ) } ) ) ).toEqual( [
				`${ name } does not exist: WordPress looks for the strings of variable-fonts/assets/js/admin.js there. Run "npm run i18n:json".`,
				`${ wrong } has the name of no script that the plugin loads. Run "npm run i18n:json".`,
			] );
		} );

		test( 'a loaded script that gets its first string', () => {
			const planted = add( 'glyphs-panel/assets/js/admin-glyphs.js', "wp.i18n.__( 'Planted string', 'typost-glyphs-panel' );" );
			expect( caused( checkScripts, [ GLYPHS ], planted ) ).toEqual( [ 'es_ES', 'fr_FR' ].map( ( locale ) =>
				expect.stringContaining( `${ jsonFileName( GLYPHS, locale, 'glyphs-panel/assets/js/admin-glyphs.js' ) } does not exist` )
			) );
		} );

		test( 'a script that gets a string but is loaded without translations', () => {
			const planted = add( 'assets/js/admin-export.js', "wp.i18n.__( 'Planted string', 'typography-stylist' );" );
			expect( caused( checkScripts, [ CORE ], planted )[ 0 ] ).toMatch( /^assets\/js\/admin-export\.js:\d+: assets\/js\/admin-export\.js has translatable strings, but no wp_set_script_translations\(\) loads/ );
		} );

		test( 'a script whose wp_set_script_translations() call is gone, or has another text domain', () => {
			const file = 'variable-fonts/variable-fonts.php';
			const text = files.read( file );
			expect( text ).toContain( 'wp_set_script_translations(' );
			expect( caused( checkScripts, [ VARIABLE ], project( { [ file ]: text.replace( 'wp_set_script_translations(', 'planted(' ) } ) ).join( '\n' ) ).toContain( 'variable-fonts/assets/js/editor.js has translatable strings, but no wp_set_script_translations()' );
			expect( caused( checkScripts, [ VARIABLE ], project( { [ file ]: text.replace( /(wp_set_script_translations\(\s*'[^']*',\s*)'[^']*'/, "$1'typost'" ) } ) ).join( '\n' ) ).toContain( 'no catalog has the text domain "typost" in variable-fonts/languages/.' );
		} );

		test( 'a new file of the inline editor, and a shared module, need their strings in each script that loads them', () => {
			const string = codeStrings( CORE, files ).strings.find( ( { file } ) => file === 'includes/available-features.php' );
			const code = `wp.i18n.__( ${ quote( string.msgid ) }, 'typography-stylist' );\n`;
			const shared = scriptStrings( CORE, add( 'assets/js/text-case.js', code ) );
			const inline = scriptStrings( CORE, project( {
				'assets/js/inline-editor/planted.js': code,
				[ INLINE_SCRIPT ]: `${ files.read( INLINE_SCRIPT ) }\nrequire( './inline-editor/planted' );\n`,
			} ) );
			const has = ( scripts, script, file ) => scripts.get( script ).some( ( item ) => item.file === file );
			expect( has( shared, INLINE_SCRIPT, 'assets/js/text-case.js' ) ).toBe( true );
			expect( has( shared, BLOCK_SCRIPT, 'assets/js/text-case.js' ) ).toBe( true );
			expect( has( inline, INLINE_SCRIPT, 'assets/js/inline-editor/planted.js' ) ).toBe( true );
			expect( has( inline, BLOCK_SCRIPT, 'assets/js/inline-editor/planted.js' ) ).toBe( false );
		} );

		test( 'a new file of the inline editor that nothing loads', () => {
			const planted = project( { 'assets/js/inline-editor/planted.js': "wp.i18n.__( 'Planted string', 'typography-stylist' );\n" } );
			expect( caused( checkScripts, [ CORE ], planted )[ 0 ] ).toContain( 'assets/js/inline-editor/planted.js has translatable strings, but no wp_set_script_translations()' );
		} );
	} );
} );

describe( 'the PHP reader', () => {
	test( 'reads the strings that make-pot reads', () => {
		const code = `<h1>__( 'Outside', 'd' )</h1>
<?php
/** __( 'Docblock', 'd' ) */
function __( $text ) {}
printf( /* translators: %s: name */ esc_html__( 'It\\'s "%s"', 'd' ), $name );
echo _n( "One\\t\\u{2019}\\x41", 'Many', count( [ 1, 2 ] ), 'd' ); // __( 'Line', 'd' ) ?>
<?= _x( 'Joined ' . 'text', 'context', 'd' ) ?>
<?php $x = <<<HTML
	__( 'Heredoc', 'd' ) $y
	HTML;
_nx_noop( 'A', 'B', 'c', 'd' );
__( $variable, 'd' );
\\__( 'Global', 'd' );`;
		const { strings, problems } = sourceStrings( 'includes/x.php', code, 'd' );
		expect( problems ).toEqual( [] );
		expect( strings ).toEqual( [
			{ msgctxt: null, msgid: 'It\'s "%s"', msgidPlural: null, where: 'includes/x.php:5' },
			{ msgctxt: null, msgid: 'One\t\u2019A', msgidPlural: 'Many', where: 'includes/x.php:6' },
			{ msgctxt: 'context', msgid: 'Joined text', msgidPlural: null, where: 'includes/x.php:7' },
			{ msgctxt: 'c', msgid: 'A', msgidPlural: 'B', where: 'includes/x.php:11' },
			{ msgctxt: null, msgid: 'Global', msgidPlural: null, where: 'includes/x.php:13' },
		] );
	} );

	test( 'fails on a string that does not end', () => {
		expect( () => phpTokens( "<?php\n$x = 'open;\n" ) ).toThrow( "line 2: ' has no end" );
	} );
} );
