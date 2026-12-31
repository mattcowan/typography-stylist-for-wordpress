/**
 * Makes the translation catalog files of the four text domains (#374). It
 * needs WP-CLI (https://wp-cli.org/) as the command `wp`, except for
 * `version`.
 *
 *   npm run i18n:pot      The templates (.pot), from the code. It builds the
 *                         block first: the strings of the block come from
 *                         its built script.
 *   npm run i18n:mo       The .mo files, from the .po files.
 *   npm run i18n:json     The .json files, from the .po files. It also
 *                         removes a .json file that no script loads.
 *   npm run i18n:version  The version in the Project-Id-Version header of
 *                         the core template and of each .po file, from
 *                         package.json. No other part of the file changes.
 *
 * No command changes a translation in a .po file.
 *
 * All the work is in a temporary folder. WP-CLI reads copies of the source
 * files and of the .po files there, and writes there. The files go to the
 * languages/ folders after the last command ends correctly, so an error on
 * the way changes nothing in the plugin folder. This also has these results:
 *
 * - make-pot sees only the files that the catalog covers
 *   (scripts/i18n-catalogs.js), so there is no --exclude list. In such a
 *   list, `*` also matches `/`: `blocks/typography-stylist/*.js` excludes
 *   the built script too.
 * - The arguments of `wp` are names that need no quotes in any shell. On
 *   Windows, `wp` is a .bat file, and Node starts one only through cmd.exe.
 *
 * A file whose content does not change stays as it is. The creation date,
 * the copyright year and the WP-CLI version in a template, and the
 * `generator` of a .json file, are not content.
 */
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const { spawnSync } = require( 'child_process' );
const { isDeepStrictEqual } = require( 'util' );
const {
	CATALOGS,
	BLOCK_SCRIPT,
	languagesFolder,
	templateFile,
	poFiles,
	templateSources,
	jsonMap,
	jsonFileName,
} = require( './i18n-catalogs' );
const { parsePo, parseMo } = require( './i18n-formats' );
const { project } = require( './source-files' );

const ROOT = path.resolve( __dirname, '..' );

const NO_WP_CLI = `WP-CLI was not found, or it does not run. The command "wp --version" must work in this shell.
Install WP-CLI from https://wp-cli.org/ and put it on the PATH as "wp".`;

/**
 * Run WP-CLI.
 *
 * @param {string[]} args Arguments, with no character that a shell reads.
 * @param {string}   cwd  The folder to run in.
 * @return {string} Standard output and standard error.
 * @throws {Error} When WP-CLI does not start or ends with an error.
 */
function wpCli( args, cwd ) {
	if ( args.some( ( arg ) => ! /^[\w./=-]+$/.test( arg ) ) ) {
		throw new Error( `An argument of "wp ${ args.join( ' ' ) }" needs quotes` );
	}
	const options = { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
	const result = process.platform === 'win32'
		? spawnSync( `wp ${ args.join( ' ' ) }`, { ...options, shell: true } )
		: spawnSync( 'wp', args, options );
	const output = `${ result.stdout || '' }${ result.stderr || '' }`;
	if ( result.error || result.status !== 0 ) {
		const reason = result.error ? result.error.message : `exit code ${ result.status }`;
		throw new Error( `"wp ${ args.join( ' ' ) }" failed (${ reason }):\n${ output.trim() }` );
	}
	return output;
}

/**
 * Stop when WP-CLI is not there.
 *
 * @param {Function} wp  wpCli().
 * @param {string}   cwd The folder to run in.
 * @throws {Error} When `wp --version` does not give the version of WP-CLI.
 */
function requireWpCli( wp, cwd ) {
	let output;
	try {
		output = wp( [ '--version' ], cwd );
	} catch ( error ) {
		throw new Error( `${ NO_WP_CLI }\n\n${ error.message }` );
	}
	if ( ! /^WP-CLI \d/m.test( output ) ) {
		throw new Error( `${ NO_WP_CLI }\n\n${ output.trim() }` );
	}
}

/**
 * Copy files into a folder, with their paths.
 *
 * @param {string[]} list   Paths from the plugin root.
 * @param {string}   prefix The part of each path to leave out.
 * @param {string}   root   The plugin root.
 * @param {string}   target The folder.
 */
function copyFiles( list, prefix, root, target ) {
	fs.mkdirSync( target, { recursive: true } );
	list.forEach( ( file ) => {
		const copy = path.join( target, file.slice( prefix.length ) );
		fs.mkdirSync( path.dirname( copy ), { recursive: true } );
		fs.copyFileSync( path.join( root, file ), copy );
	} );
}

/**
 * Make the templates.
 *
 * @param {Object} context { files, root, temp, wp, out }.
 * @return {Object[]} The new files: { file, content, same }.
 */
function makeTemplates( { files, root, temp, wp, out } ) {
	if ( ! fs.existsSync( path.join( root, BLOCK_SCRIPT ) ) ) {
		throw new Error( `${ BLOCK_SCRIPT } does not exist. Use "npm run i18n:pot", which builds the block first.` );
	}
	const text = ( content ) => content
		.toString( 'utf8' )
		.replace( /\r/g, '' )
		.replace( /^"(POT-Creation-Date|X-Generator):.*\n/gm, '' )
		.replace( /^# Copyright \(C\) \d+/, '' );
	return CATALOGS.map( ( catalog ) => {
		const { domain, folder } = catalog;
		copyFiles( templateSources( catalog, files ), folder && `${ folder }/`, root, path.join( temp, domain ) );
		// --slug: without it, the folder name is in the support address.
		const output = wp( [ 'i18n', 'make-pot', domain, `${ domain }.pot`, '--slug=typography-stylist', `--domain=${ domain }`, '--debug=make-pot' ], temp );
		// make-pot leaves out a file that it cannot parse, and only a debug
		// line says so
		const unread = output.match( /Could not parse file .*/g );
		if ( unread ) {
			throw new Error( `WP-CLI left out strings of ${ domain }:\n${ unread.join( '\n' ) }` );
		}
		( output.match( /^Warning: .*/gm ) || [] ).forEach( ( warning ) => out( `${ domain }: ${ warning }` ) );
		return {
			file: templateFile( catalog ),
			content: fs.readFileSync( path.join( temp, `${ domain }.pot` ) ),
			same: ( before, after ) => text( before ) === text( after ),
		};
	} );
}

/**
 * Compile the .mo files.
 *
 * @param {Object} context { files, root, temp, wp }.
 * @return {Object[]} The new files: { file, content, same }.
 */
function makeMo( { files, root, temp, wp } ) {
	return CATALOGS.flatMap( ( catalog ) => {
		const { domain } = catalog;
		const folder = `${ languagesFolder( catalog ) }/`;
		const list = poFiles( catalog, files ).map( ( { file } ) => file );
		copyFiles( list, folder, root, path.join( temp, domain ) );
		wp( [ 'i18n', 'make-mo', domain, `${ domain }-out` ], temp );
		return list.map( ( file ) => {
			const name = file.slice( folder.length ).replace( /\.po$/, '.mo' );
			return {
				file: folder + name,
				content: fs.readFileSync( path.join( temp, `${ domain }-out`, name ) ),
				same: ( before, after ) => isDeepStrictEqual( parseMo( before ), parseMo( after ) ),
			};
		} );
	} );
}

/**
 * Make the .json files, and find the ones that no script loads.
 *
 * @param {Object} context { files, root, temp, wp }.
 * @return {Object[]} The new files: { file, content, same }. `content` is
 *         null for a file to remove.
 */
function makeJson( { files, root, temp, wp } ) {
	const content = ( buffer ) => ( { ...JSON.parse( buffer.toString( 'utf8' ) ), generator: '' } );
	return CATALOGS.flatMap( ( catalog ) => {
		const { domain } = catalog;
		const folder = `${ languagesFolder( catalog ) }/`;
		const list = poFiles( catalog, files );
		const map = jsonMap( catalog, files );

		// make-json leaves out a string, with no warning, when the map does
		// not name its file. So find these first, and know which files to
		// expect.
		const expected = new Set();
		list.forEach( ( { file, locale } ) => {
			parsePo( files.read( file ) ).forEach( ( { line, references } ) => {
				references.filter( ( reference ) => /\.jsx?$/.test( reference ) ).forEach( ( reference ) => {
					if ( ! Object.prototype.hasOwnProperty.call( map, reference ) ) {
						throw new Error( `${ file }:${ line } has the reference ${ reference }, which is not a JavaScript file of this catalog. Copy the "#:" lines of the entry from ${ templateFile( catalog ) }.` );
					}
					map[ reference ].forEach( ( script ) => expected.add( jsonFileName( catalog, locale, script ) ) );
				} );
			} );
		} );

		copyFiles( list.map( ( { file } ) => file ), folder, root, path.join( temp, domain ) );
		fs.writeFileSync( path.join( temp, `${ domain }-map.json` ), JSON.stringify( map ) );
		// --no-purge: without it, the JavaScript strings leave the .po files
		wp( [ 'i18n', 'make-json', domain, `${ domain }-out`, '--no-purge', `--domain=${ domain }`, `--use-map=${ domain }-map.json` ], temp );

		const made = fs.readdirSync( path.join( temp, `${ domain }-out` ) ).sort();
		const [ have, want ] = [ made, [ ...expected ].sort() ].map( ( names ) => names.join( ', ' ) );
		if ( have !== want ) {
			throw new Error( `WP-CLI made other .json files for ${ domain } than WordPress loads.\nMade: ${ have }\nExpected: ${ want }` );
		}
		const orphans = files.list( languagesFolder( catalog ) ).map( ( { name } ) => name ).filter( ( name ) => name.endsWith( '.json' ) && ! expected.has( name ) );
		return [
			...made.map( ( name ) => ( {
				file: folder + name,
				content: fs.readFileSync( path.join( temp, `${ domain }-out`, name ) ),
				same: ( before, after ) => isDeepStrictEqual( content( before ), content( after ) ),
			} ) ),
			...orphans.map( ( name ) => ( { file: folder + name, content: null } ) ),
		];
	} );
}

/**
 * Set the version in the Project-Id-Version headers. The templates of the
 * modules have an empty header, because make-pot finds no plugin header in
 * these folders.
 *
 * @param {Object} context { files }.
 * @return {Object[]} The new files: { file, content, same }.
 */
function setVersion( { files } ) {
	const { version } = JSON.parse( files.read( 'package.json' ) );
	const list = CATALOGS.flatMap( ( catalog ) => [
		...( catalog.folder ? [] : [ templateFile( catalog ) ] ),
		...poFiles( catalog, files ).map( ( { file } ) => file ),
	] );
	return list.map( ( file ) => {
		const text = files.read( file );
		const header = /^("Project-Id-Version: Typography Stylist )[^"\\]*(?=\\n"\r?$)/m;
		if ( ! header.test( text ) ) {
			throw new Error( `${ file } has no header "Project-Id-Version: Typography Stylist X.Y.Z"` );
		}
		return {
			file,
			content: Buffer.from( text.replace( header, ( match, start ) => start + version ) ),
			same: ( before, after ) => before.equals( after ),
		};
	} );
}

const COMMANDS = { pot: makeTemplates, mo: makeMo, json: makeJson, version: setVersion };

/**
 * Run one command.
 *
 * @param {string}   name           A key of COMMANDS.
 * @param {Object}   [options]      For the tests.
 * @param {string}   [options.root] The plugin root.
 * @param {Function} [options.wp]   Runs WP-CLI, see wpCli().
 * @param {Function} [options.out]  Prints a line.
 * @throws {Error} When a step fails. The message says that no file changed,
 *                 unless a write to the languages/ folders failed.
 */
function run( name, { root = ROOT, wp = wpCli, out = () => {} } = {} ) {
	const temp = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-i18n-' ) );
	let results;
	try {
		if ( name !== 'version' ) {
			requireWpCli( wp, temp );
		}
		results = COMMANDS[ name ]( { files: project( {}, root ), root, temp, wp, out } );
	} catch ( error ) {
		throw new Error( `${ error.message }\n\nNo file was changed.` );
	} finally {
		fs.rmSync( temp, { recursive: true, force: true } );
	}

	results.forEach( ( { file, content, same } ) => {
		const target = path.join( root, file );
		if ( content === null ) {
			fs.unlinkSync( target );
			out( `removed    ${ file } (no script loads it)` );
			return;
		}
		const before = fs.existsSync( target ) ? fs.readFileSync( target ) : null;
		let unchanged;
		try {
			unchanged = before !== null && same( before, content );
		} catch ( error ) {
			unchanged = false; // for example a file with conflict markers
		}
		if ( unchanged ) {
			out( `no change  ${ file }` );
			return;
		}
		fs.writeFileSync( target, content );
		out( `${ before ? 'updated  ' : 'new      ' }  ${ file }` );
	} );
}

module.exports = { run };

if ( require.main === module ) {
	const name = process.argv[ 2 ];
	if ( process.argv.length !== 3 || ! Object.prototype.hasOwnProperty.call( COMMANDS, name ) ) {
		process.stderr.write( `Usage: node scripts/i18n.js <${ Object.keys( COMMANDS ).join( '|' ) }>\n` );
		process.exit( 1 );
	}
	try {
		run( name, { out: ( line ) => process.stdout.write( `${ line }\n` ) } );
	} catch ( error ) {
		process.stderr.write( `${ error.message }\n` );
		process.exit( 1 );
	}
}
