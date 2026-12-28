/**
 * The four translation catalogs, the code that each one covers, and the
 * script that gets each JavaScript string (#374).
 *
 * scripts/i18n.js makes the catalog files from this, and
 * scripts/__tests__/i18n-catalogs.test.js compares the committed files with
 * it. Nothing here is a list of source files: a new file is found in its
 * folder, or through the import that loads it.
 *
 * WordPress loads one .json file for each script. Its name has the MD5 hash
 * of the path of that script, from the plugin root and without `.min`. A
 * string from a source file that a bundler puts into another script must go
 * into the .json file of that script, or it shows in English (jsonMap()).
 */
const crypto = require( 'crypto' );
const ignore = require( 'ignore' );
const { importClosure } = require( './source-files' );

/**
 * One text domain each. `folder` is the root of the catalog: its strings
 * come from the files in it, and its file references are relative to it.
 */
const CATALOGS = [
	{ domain: 'typography-stylist', folder: '' },
	{ domain: 'typost-glyphs-panel', folder: 'glyphs-panel' },
	{ domain: 'typost-variable-fonts', folder: 'variable-fonts' },
	{ domain: 'typost-paragraph-styles', folder: 'paragraph-styles' },
];

const BLOCK_FOLDER = 'blocks/typography-stylist/';
const BLOCK_SCRIPT = `${ BLOCK_FOLDER }build/index.js`;

/**
 * The scripts that a bundler joins from many source files (package.json,
 * build:js:editor and build:block): the entry file, and the script that
 * WordPress loads, without `.min`.
 */
const BUNDLES = [
	{ entry: 'assets/js/block-editor.js', script: 'assets/js/block-editor.js' },
	{ entry: `${ BLOCK_FOLDER }index.js`, script: BLOCK_SCRIPT },
];

// The files that can hold a translatable string
const CODE_FILE = /\.(php|jsx?)$|(^|\/)block\.json$/;

const isScript = ( file ) => /\.jsx?$/.test( file );
const inFolder = ( folder, file ) => ( folder ? `${ folder }/${ file }` : file );

/**
 * The languages/ folder of a catalog.
 *
 * @param {Object} catalog One of CATALOGS.
 * @return {string} Path from the plugin root.
 */
function languagesFolder( catalog ) {
	return inFolder( catalog.folder, 'languages' );
}

/**
 * The template of a catalog.
 *
 * @param {Object} catalog One of CATALOGS.
 * @return {string} Path from the plugin root.
 */
function templateFile( catalog ) {
	return `${ languagesFolder( catalog ) }/${ catalog.domain }.pot`;
}

/**
 * The .po files of a catalog.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project (scripts/source-files.js).
 * @return {{file: string, locale: string}[]} Each file and its locale.
 * @throws {Error} When a .po file is not named {domain}-{locale}.po.
 */
function poFiles( catalog, files ) {
	const folder = languagesFolder( catalog );
	return files
		.list( folder )
		.filter( ( { name } ) => name.endsWith( '.po' ) )
		.map( ( { name } ) => {
			const prefix = `${ catalog.domain }-`;
			if ( ! name.startsWith( prefix ) ) {
				throw new Error( `${ folder }/${ name } is not named ${ prefix }{locale}.po` );
			}
			return { file: `${ folder }/${ name }`, locale: name.slice( prefix.length, -'.po'.length ) };
		} );
}

/**
 * The files of a catalog that can hold a string: the PHP, JavaScript and
 * block.json files that ship (.distignore), as the authors write them. No
 * compiled file and no third-party library is in the list.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {string[]} Paths from the plugin root.
 */
function codeFiles( catalog, files ) {
	const excluded = ignore().add( files.read( '.distignore' ) );
	const otherFolders = CATALOGS.filter( ( other ) => other !== catalog && other.folder ).map( ( other ) => other.folder );
	const found = [];
	const walk = ( folder ) => {
		files.list( folder ).forEach( ( { name, dir } ) => {
			const rel = inFolder( folder, name );
			if ( excluded.ignores( rel ) || ( dir && excluded.ignores( `${ rel }/` ) ) || otherFolders.includes( rel ) ) {
				return;
			}
			if ( dir ) {
				walk( rel );
			} else if ( CODE_FILE.test( rel ) ) {
				found.push( rel );
			}
		} );
	};
	walk( catalog.folder );
	return found;
}

/**
 * The files that the template of a catalog is made from. The strings of the
 * block come from its built script, not from the files in its folder.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {string[]} Paths from the plugin root.
 */
function templateSources( catalog, files ) {
	const sources = codeFiles( catalog, files ).filter( ( file ) => ! ( file.startsWith( BLOCK_FOLDER ) && isScript( file ) ) );
	return catalog.folder ? sources : [ ...sources, BLOCK_SCRIPT ];
}

// The bundles of each project, followed once (see bundleFiles())
const FOLLOWED = new WeakMap();

/**
 * The source files of each bundle.
 *
 * @param {Object} files The project.
 * @return {{script: string, files: Map}[]} Each script of BUNDLES, with the
 *         files that its entry file loads.
 * @throws {Error} When the imports of a bundle cannot be followed.
 */
function bundleFiles( files ) {
	if ( ! FOLLOWED.has( files ) ) {
		FOLLOWED.set( files, BUNDLES.map( ( { entry, script } ) => {
			const closure = importClosure( entry, files );
			if ( closure.problems.length ) {
				throw new Error( `The source files of ${ script } cannot be found:\n${ closure.problems.join( '\n' ) }` );
			}
			return { script, files: closure.files };
		} ) );
	}
	return FOLLOWED.get( files );
}

/**
 * The scripts whose .json file gets the strings of each JavaScript file: the
 * bundles that load the file, or the file itself when no bundle does.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {Map<string, string[]>} Paths from the plugin root. A script has
 *         no `.min` in its name.
 */
function scriptsOfFiles( catalog, files ) {
	const bundles = catalog.folder ? [] : bundleFiles( files );
	const scripts = new Map( bundles.map( ( { script } ) => [ script, [ script ] ] ) );
	codeFiles( catalog, files ).filter( isScript ).forEach( ( file ) => {
		const loadedBy = bundles.filter( ( bundle ) => bundle.files.has( file ) ).map( ( { script } ) => script );
		scripts.set( file, loadedBy.length ? loadedBy : [ file ] );
	} );
	return scripts;
}

/**
 * The map for `wp i18n make-json --use-map`: from each JavaScript file, as
 * the catalog names it, to the scripts whose .json file gets its strings.
 *
 * With a map, make-json drops each string whose file the map does not name,
 * with no warning, so the map names every JavaScript file.
 *
 * Each script has `.min` in its name on purpose. make-json removes `.min`
 * before it makes the hash, with the pattern `/.min.js$/`, whose dots match
 * any character (WP-CLI 2.12): it changes `admin.js` to `a.js`. In
 * `admin.min.js` it finds the real `.min`, and a version with a corrected
 * pattern gives the same result.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {Object} files   The project.
 * @return {Object<string, string[]>} The map.
 */
function jsonMap( catalog, files ) {
	const map = {};
	scriptsOfFiles( catalog, files ).forEach( ( scripts, file ) => {
		const reference = catalog.folder ? file.slice( catalog.folder.length + 1 ) : file;
		map[ reference ] = scripts.map( ( script ) => script.replace( /\.js$/, '.min.js' ) );
	} );
	return map;
}

/**
 * The name of the .json file that WordPress loads for a script.
 *
 * @param {Object} catalog One of CATALOGS.
 * @param {string} locale  WordPress locale code.
 * @param {string} script  Path of the script from the plugin root.
 * @return {string} File name.
 */
function jsonFileName( catalog, locale, script ) {
	const hash = crypto.createHash( 'md5' ).update( script.replace( /\.min\.js$/, '.js' ) ).digest( 'hex' );
	return `${ catalog.domain }-${ locale }-${ hash }.json`;
}

module.exports = {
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
};
