/**
 * The plugin's source files, and the files that a bundle's entry file loads.
 *
 * __tests__/build-txt.test.js (BUILD.txt names each source file of a
 * bundle) and the translation scripts (scripts/i18n-catalogs.js: which
 * script gets the strings of a source file) use the same code, so they
 * cannot disagree about what a bundle holds.
 *
 * It never opens compiled output or packages (isOffLimits()). The messages
 * say "the test", because the test is what reports them in CI.
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { parseSync, traverse } = require( '@babel/core' );

const ROOT = path.resolve( __dirname, '..' );

// Folders and files the test never opens: compiled output and packages.
const SKIP_DIRS = [ 'node_modules', 'vendor', 'build', '.git' ];
const COMPILED_FILE = /\.min\.(js|css)$/;

const JS_FILE = /\.(js|jsx|mjs|cjs)$/;
// A path resolves to one of these files, or to the index.js of a folder.
// When more than one exists, the import fails as ambiguous.
const FILE_SUFFIXES = [ '', '.js', '.jsx', '.json' ];

// The imports of each file text, parsed once (see fileImports()).
const IMPORT_CACHE = new Map();

/**
 * True when a relative path is compiled output or inside a skipped folder.
 *
 * @param {string} rel `/`-separated path from the plugin root.
 * @return {boolean} Whether the test must not open it.
 */
function isOffLimits( rel ) {
	return (
		COMPILED_FILE.test( rel ) ||
		rel.split( '/' ).some( ( part ) => SKIP_DIRS.indexOf( part ) !== -1 )
	);
}

/**
 * The plugin files as the checks see them: read, test and list, by
 * `/`-separated paths from the plugin root. `changes` replaces the text of
 * a file (a string) or removes it (null), so that the control tests can
 * plant a change without writing to the disk.
 *
 * @param {Object<string, ?string>} [changes] Planted files.
 * @param {string}                  [root]    The plugin root.
 * @return {{read: Function, isFile: Function, list: Function}} The project.
 */
function project( changes = {}, root = ROOT ) {
	const has = ( rel ) => Object.prototype.hasOwnProperty.call( changes, rel );
	const abs = ( rel ) => path.join( root, ...rel.split( '/' ) );
	const isFile = ( rel ) => {
		if ( isOffLimits( rel ) ) {
			return false;
		}
		if ( has( rel ) ) {
			return changes[ rel ] !== null;
		}
		try {
			return fs.statSync( abs( rel ) ).isFile();
		} catch ( error ) {
			return false;
		}
	};
	return {
		isFile,
		read( rel ) {
			if ( ! isFile( rel ) ) {
				throw new Error( `${ rel } is not a file the test can read` );
			}
			return has( rel ) ? changes[ rel ] : fs.readFileSync( abs( rel ), 'utf8' );
		},
		/**
		 * The entries of a folder: `{ name, dir }`, without off-limits ones.
		 *
		 * @param {string} relDir Folder, '' for the root.
		 * @return {{name: string, dir: boolean}[]} Entries, sorted by name.
		 */
		list( relDir ) {
			const prefix = relDir ? `${ relDir }/` : '';
			const entries = new Map();
			try {
				fs.readdirSync( abs( relDir ), { withFileTypes: true } ).forEach( ( entry ) => {
					entries.set( entry.name, entry.isDirectory() );
				} );
			} catch ( error ) {
				// A folder that does not exist has no entries.
			}
			Object.keys( changes ).forEach( ( rel ) => {
				if ( rel.indexOf( prefix ) !== 0 ) {
					return;
				}
				const rest = rel.slice( prefix.length ).split( '/' );
				if ( rest.length > 1 ) {
					entries.set( rest[ 0 ], true );
				} else if ( changes[ rel ] === null ) {
					entries.delete( rest[ 0 ] );
				} else {
					entries.set( rest[ 0 ], false );
				}
			} );
			return Array.from( entries, ( [ name, dir ] ) => ( { name, dir } ) )
				.filter( ( entry ) => ! isOffLimits( prefix + entry.name ) )
				.sort( ( a, b ) => ( a.name < b.name ? -1 : 1 ) );
		},
	};
}

/**
 * The relative module paths one JavaScript file loads.
 *
 * @param {string} rel    The file.
 * @param {string} source Its text.
 * @return {{specifiers: string[], problems: string[]}} Paths as written, and
 *         the loads the test cannot read.
 */
function fileImports( rel, source ) {
	// The control tests scan the same files again: parse each text once.
	const key = `${ rel }\n${ source }`;
	if ( ! IMPORT_CACHE.has( key ) ) {
		IMPORT_CACHE.set( key, scanImports( rel, source ) );
	}
	return IMPORT_CACHE.get( key );
}

/**
 * Parses one JavaScript file, with or without JSX.
 *
 * @param {string} rel    The file.
 * @param {string} source Its text.
 * @return {Object} The Babel AST.
 * @throws {Error} When Babel cannot parse it; the message names the file.
 */
function parseJs( rel, source ) {
	try {
		return parseSync( source, {
			filename: rel,
			babelrc: false,
			configFile: false,
			sourceType: 'unambiguous',
			parserOpts: { plugins: [ 'jsx' ] },
		} );
	} catch ( error ) {
		// Babel starts the message with the absolute file name.
		const reason = error.message.split( '\n' )[ 0 ].replace( /^.*\.(js|jsx|mjs|cjs): /, '' );
		throw new Error( `${ rel }: Babel cannot parse it (${ reason })` );
	}
}

/**
 * Parses one file for fileImports().
 *
 * @param {string} rel    The file.
 * @param {string} source Its text.
 * @return {{specifiers: string[], problems: string[]}} See fileImports().
 */
function scanImports( rel, source ) {
	const specifiers = [];
	const problems = [];
	let ast;
	try {
		ast = parseJs( rel, source );
	} catch ( error ) {
		return { specifiers, problems: [ error.message ] };
	}
	const at = ( node ) => `${ rel }:${ node.loc ? node.loc.start.line : '?' }`;
	const literal = ( node ) => {
		if ( node && node.type === 'StringLiteral' ) {
			return node.value;
		}
		if ( node && node.type === 'TemplateLiteral' && node.expressions.length === 0 ) {
			return node.quasis[ 0 ].value.cooked;
		}
		return null;
	};
	const fromSource = ( nodePath ) => {
		if ( nodePath.node.source ) {
			specifiers.push( nodePath.node.source.value );
		}
	};
	traverse( ast, {
		ImportDeclaration: fromSource,
		ExportNamedDeclaration: fromSource,
		ExportAllDeclaration: fromSource,
		Import( nodePath ) {
			problems.push( `${ at( nodePath.node ) }: import() loads a module the test cannot follow` );
		},
		ImportExpression( nodePath ) {
			problems.push( `${ at( nodePath.node ) }: import() loads a module the test cannot follow` );
		},
		Identifier( nodePath ) {
			const { node, parent } = nodePath;
			if ( node.name !== 'require' || ! nodePath.isReferencedIdentifier() ) {
				return;
			}
			if ( parent.type !== 'CallExpression' || parent.callee !== node ) {
				problems.push( `${ at( node ) }: require is used other than in a call (a typeof check or an alias); the test cannot follow what it loads` );
				return;
			}
			const value = parent.arguments.length === 1 ? literal( parent.arguments[ 0 ] ) : null;
			if ( value === null ) {
				problems.push( `${ at( node ) }: require() without one literal string; the test cannot follow what it loads` );
				return;
			}
			specifiers.push( value );
		},
	} );
	return { specifiers, problems };
}

/**
 * The entry file of a bundle and every file it imports, followed through
 * each file.
 *
 * @param {string} entry The entry file.
 * @param {Object} files The project.
 * @return {{files: Map<string, string>, problems: string[]}} Each file with
 *         the file that imports it first ('' for the entry), and the
 *         imports the test cannot read.
 */
function importClosure( entry, files ) {
	const found = new Map( [ [ entry, '' ] ] );
	const problems = [];
	const queue = [ entry ];
	if ( ! files.isFile( entry ) ) {
		return { files: found, problems: [ `the bundle entry ${ entry } is not a file` ] };
	}
	while ( queue.length ) {
		const rel = queue.shift();
		if ( ! JS_FILE.test( rel ) ) {
			continue;
		}
		const result = fileImports( rel, files.read( rel ) );
		problems.push( ...result.problems );
		result.specifiers.forEach( ( specifier ) => {
			if ( ! /^\.\.?(\/|$)/.test( specifier ) ) {
				// A package (@wordpress/*): external, not part of the bundle.
				return;
			}
			const base = path.posix.normalize( path.posix.join( path.posix.dirname( rel ), specifier ) );
			if ( base === '..' || base.indexOf( '../' ) === 0 ) {
				problems.push( `${ rel }: "${ specifier }" is outside the plugin` );
				return;
			}
			const matches = FILE_SUFFIXES.map( ( suffix ) => base + suffix ).filter( ( candidate ) => files.isFile( candidate ) );
			if ( matches.length === 0 && files.isFile( `${ base }/package.json` ) ) {
				// Browserify and webpack load the folder's "main" before index.js
				problems.push( `${ rel }: "${ specifier }" is a folder with a package.json, whose "main" the test does not read` );
				return;
			}
			if ( files.isFile( `${ base }/index.js` ) ) {
				matches.push( `${ base }/index.js` );
			}
			if ( matches.length > 1 ) {
				// Browserify and webpack try the extensions in different orders,
				// so the test does not choose one
				problems.push( `${ rel }: "${ specifier }" matches more than one file (${ matches.join( ', ' ) }), and the bundlers do not resolve it in the same order` );
				return;
			}
			const target = matches[ 0 ];
			if ( ! target ) {
				const why = isOffLimits( base ) ? 'is a compiled file or a package folder' : 'resolves to no file';
				problems.push( `${ rel }: "${ specifier }" ${ why }` );
				return;
			}
			if ( ! found.has( target ) ) {
				found.set( target, rel );
				queue.push( target );
			}
		} );
	}
	return { files: found, problems };
}

module.exports = { project, parseJs, importClosure };
