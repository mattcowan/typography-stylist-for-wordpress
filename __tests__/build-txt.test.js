/**
 * BUILD.txt names the real source files of each compiled file (#442).
 *
 * BUILD.txt ships in the plugin zip. Its section 3 has one entry for each
 * compiled file, separated by lines of dashes:
 *
 *   Output:  assets/js/block-editor.min.js
 *   Command: npm run build:js:editor
 *            (browserify assets/js/block-editor.js -o … -t [ babelify ], …)
 *   Source:  assets/js/block-editor.js
 *   Source:  assets/js/inline-editor/*.js
 *
 * This test reads that section, the scripts in package.json and the
 * JavaScript of the two bundles, and fails when they do not agree:
 *
 * - A `Source:` path or glob matches no file. A glob has `*` in one or more
 *   parts of the path; `*` matches any characters except `/`, so
 *   `qft/*.js` does not reach `qft/__tests__/`. Other glob forms (`**`,
 *   `?`, `[…]`, `{…}`) fail as unreadable.
 * - A `Command:` names a script that is not in package.json, or a script
 *   that "npm run build" does not run. When the lines under `Command:`
 *   give a copy of the script in parentheses, the copy must start with
 *   the script text.
 * - A `build:*` script, or a script that "npm run build" runs, writes a
 *   file that no entry names as an `Output:`, or more than one script
 *   writes the same file. The output forms are `-o <file>`,
 *   `--output <file>` (or `=`) and, for `wp-scripts build`,
 *   `--output-path <dir>` (or `=`): wp-scripts writes `<name>.js` and
 *   `<name>.asset.php` there, one pair for each entry file.
 * - The `Output:` lines of an entry are not the files its command writes.
 * - The `Source:` lines of an entry are not its real source files. For a
 *   bundler (browserify, `wp-scripts build`) the source files are the entry
 *   file and every file it imports: relative `import`, `export … from` and
 *   `require()`, followed through each file. A path without an extension
 *   resolves to `<path>`, `<path>.js`, `<path>.jsx`, `<path>.json` or
 *   `<path>/index.js`. When more than one of these exists, the import
 *   fails: browserify and webpack try them in different orders. Package
 *   imports (`@wordpress/*`) are external and are not followed. An
 *   imported `.css`, `.scss` or `.json`
 *   file counts as a source, but the test does not read its own imports
 *   (a Sass `@import`, for example). For another tool (terser, cleancss)
 *   the source files are its input files. Both directions fail: a source
 *   file that the entry does not list, and a listed file that is not a
 *   source.
 *
 * The test fails when it cannot read a part of the build, so that it never
 * passes on a part it did not see: a `require()` whose argument is not a
 * literal string, an `import()`, `require` used other than in a call (a
 * `typeof require` check too), an import that resolves to no file or to a
 * compiled file, an import of a folder with a package.json (its "main" can
 * name another file than index.js), a file Babel cannot parse, a build
 * script with other shell syntax than `&&` (`;`, `|`, `<`, `>`, a single
 * `&`, quotes, `$`), a tool or a tool option the test does not know (add it
 * to TOOLS: an option such as terser's `--source-map` can write another
 * file), a tool argument that is neither an option nor an input file the
 * test reads, and an entry line that is not one of the fields.
 *
 * The test needs no build and no network. It never reads `build/`,
 * `node_modules/`, `vendor/` or a `*.min.js` / `*.min.css` file: a compiled
 * file is never a source, so a `Source:` line that names one matches no
 * file. Every check takes its input as arguments (the BUILD.txt text, the
 * package.json object and a view of the files that can hold planted files),
 * so the control tests below plant each kind of change on in-memory copies.
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { parseSync, traverse } = require( '@babel/core' );

const ROOT = path.resolve( __dirname, '..' );

const FIELDS = [ 'Output', 'Command', 'Purpose', 'Source' ];

/**
 * The build tools the test can read. A bundler joins its entry file and
 * every file the entry imports; another tool reads only its input files.
 *
 * `options` lists each option the test reads, by what it takes: 'output'
 * (the file it writes), 'output-path' (wp-scripts' folder), 'value' (a
 * value the test skips; `[ … ]` counts as one value) or 'flag' (no value).
 * Any other option fails, because it can change what the tool writes.
 */
const TOOLS = {
	browserify: { bundler: true, options: { '-o': 'output', '-t': 'value' } },
	'wp-scripts': { bundler: true, subcommand: 'build', options: { '--output-path': 'output-path' } },
	terser: { bundler: false, options: { '--output': 'output', '--compress': 'flag', '--mangle': 'flag' } },
	cleancss: { bundler: false, options: { '-o': 'output' } },
};

// Folders and files the test never opens: compiled output and packages.
const SKIP_DIRS = [ 'node_modules', 'vendor', 'build', '.git' ];
const COMPILED_FILE = /\.min\.(js|css)$/;

const JS_FILE = /\.(js|jsx|mjs|cjs)$/;
const INPUT_FILE = /\.(js|jsx|mjs|cjs|css|scss)$/;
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
 * @return {{read: Function, isFile: Function, list: Function}} The project.
 */
function project( changes = {} ) {
	const has = ( rel ) => Object.prototype.hasOwnProperty.call( changes, rel );
	const abs = ( rel ) => path.join( ROOT, ...rel.split( '/' ) );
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
 * Reads the entries of section 3 of BUILD.txt.
 *
 * @param {string} text BUILD.txt.
 * @return {{entries: Object[], problems: string[]}} Each entry has
 *         `outputs`, `command` (the script name), `commandCopy` (the text
 *         in parentheses under it, or ''), `sources` and `line`.
 */
function parseBuildTxt( text ) {
	const lines = text.split( /\r?\n/ );
	const problems = [];
	// A section title: "4. THIRD-PARTY LIBRARIES" (a numbered step in
	// prose is not one).
	const header = /^\d+\.\s+[A-Z][A-Z0-9 ,&()'-]*$/;
	const start = lines.findIndex( ( line ) =>
		/^\d+\.\s+COMPILED FILES AND THEIR SOURCE FILES\s*$/.test( line )
	);
	if ( start === -1 ) {
		return {
			entries: [],
			problems: [ 'BUILD.txt has no section "COMPILED FILES AND THEIR SOURCE FILES"' ],
		};
	}
	let end = lines.findIndex( ( line, i ) => i > start && header.test( line ) );
	if ( end === -1 ) {
		end = lines.length;
	}

	const entries = [];
	let entry = null;
	let field = null;
	const finish = () => {
		if ( entry && ( entry.outputs.length || entry.commands.length || entry.sources.length ) ) {
			entries.push( entry );
		}
	};
	for ( let i = start + 1; i < end; i++ ) {
		const line = lines[ i ];
		const where = `BUILD.txt:${ i + 1 }`;
		if ( /^-{10,}\s*$/.test( line ) ) {
			finish();
			entry = { outputs: [], commands: [], commandCopy: '', sources: [], line: i + 1 };
			field = null;
			continue;
		}
		if ( ! entry ) {
			continue;
		}
		const match = /^([A-Za-z]+):\s*(.*?)\s*$/.exec( line );
		if ( match ) {
			field = match[ 1 ];
			const value = match[ 2 ];
			if ( FIELDS.indexOf( field ) === -1 ) {
				problems.push( `${ where }: "${ field }:" is not an entry field (${ FIELDS.join( ', ' ) })` );
				field = null;
			} else if ( field === 'Output' ) {
				entry.outputs.push( value );
			} else if ( field === 'Source' ) {
				entry.sources.push( value );
			} else if ( field === 'Command' ) {
				const command = /^npm run (\S+)$/.exec( value );
				if ( command ) {
					entry.commands.push( command[ 1 ] );
				} else {
					problems.push( `${ where }: a Command: line must be "npm run <script>", not "${ value }"` );
				}
			}
			continue;
		}
		if ( /^\s+\S/.test( line ) && field === 'Command' ) {
			entry.commandCopy += ' ' + line.trim();
			continue;
		}
		if ( /^\s+\S/.test( line ) && field ) {
			continue;
		}
		// A blank line or prose ends the field.
		field = null;
	}
	finish();

	entries.forEach( ( item ) => {
		const where = `the BUILD.txt entry at line ${ item.line }`;
		if ( item.outputs.length === 0 ) {
			problems.push( `${ where } has no Output: line` );
		}
		if ( item.commands.length !== 1 ) {
			problems.push( `${ where } has ${ item.commands.length } Command: lines; it needs one` );
		}
		if ( item.sources.length === 0 ) {
			problems.push( `${ where } has no Source: line` );
		}
		item.command = item.commands[ 0 ];
		item.commandCopy = item.commandCopy.replace( /\s+/g, ' ' ).trim();
	} );
	return { entries, problems };
}

/**
 * The files a `Source:` path or glob matches.
 *
 * @param {string} pattern A path from the plugin root; `*` in a part
 *                         matches any characters except `/`.
 * @param {Object} files   The project.
 * @return {?string[]} The files, sorted; null when the pattern has a form
 *                     the test does not read.
 */
function expandSource( pattern, files ) {
	if ( /\*\*|[?[\]{}\\]/.test( pattern ) || pattern.indexOf( '/' ) === 0 ) {
		return null;
	}
	if ( pattern.indexOf( '*' ) === -1 ) {
		return files.isFile( pattern ) ? [ pattern ] : [];
	}
	const parts = pattern.split( '/' );
	let found = [ '' ];
	parts.forEach( ( part, i ) => {
		const last = i === parts.length - 1;
		const regex = new RegExp(
			'^' + part.split( '*' ).map( ( piece ) => piece.replace( /[.+^$()|]/g, '\\$&' ) ).join( '[^/]*' ) + '$'
		);
		const next = [];
		found.forEach( ( dir ) => {
			files.list( dir ).forEach( ( entry ) => {
				if ( entry.dir !== last && regex.test( entry.name ) ) {
					next.push( dir ? `${ dir }/${ entry.name }` : entry.name );
				}
			} );
		} );
		found = next;
	} );
	return found.sort();
}

/**
 * Reads one command of a build script: either `npm run <script>` or a tool
 * with its input and output files.
 *
 * @param {string} part One command (the text between `&&`).
 * @return {Object} `{ run }`, or `{ tool, bundler, inputs, outputs }`, or
 *                  `{ problem }`.
 */
function parseCommand( part ) {
	const tokens = part.trim().split( /\s+/ );
	if ( /[;|<>&'"`$]/.test( part ) ) {
		return { problem: `"${ part.trim() }" has a shell form the test does not read` };
	}
	if ( tokens[ 0 ] === 'npm' ) {
		if ( tokens.length === 3 && tokens[ 1 ] === 'run' ) {
			return { run: tokens[ 2 ] };
		}
		return { problem: `"${ part.trim() }" is an npm command the test does not read` };
	}
	const tool = TOOLS[ tokens[ 0 ] ];
	if ( ! tool ) {
		return { problem: `the test does not know the tool "${ tokens[ 0 ] }" (add it to TOOLS in __tests__/build-txt.test.js)` };
	}
	let args = tokens.slice( 1 );
	if ( tool.subcommand ) {
		if ( args[ 0 ] !== tool.subcommand ) {
			return { problem: `"${ part.trim() }" is not "${ tokens[ 0 ] } ${ tool.subcommand }"` };
		}
		args = args.slice( 1 );
	}
	const inputs = [];
	const outputs = [];
	let outputPath = null;
	for ( let i = 0; i < args.length; i++ ) {
		const arg = args[ i ];
		if ( arg.charAt( 0 ) !== '-' ) {
			if ( ! INPUT_FILE.test( arg ) ) {
				return { problem: `"${ part.trim() }" has the argument ${ arg }, which the test does not read as an input file` };
			}
			inputs.push( arg );
			continue;
		}
		const joined = /^(--[^=]+)=(.*)$/.exec( arg );
		const option = joined ? joined[ 1 ] : arg;
		const kind = Object.prototype.hasOwnProperty.call( tool.options, option ) ? tool.options[ option ] : null;
		if ( ! kind ) {
			return { problem: `"${ part.trim() }" has the option ${ option }, which the test does not read (add it to TOOLS in __tests__/build-txt.test.js)` };
		}
		if ( kind === 'flag' ) {
			if ( joined ) {
				return { problem: `"${ part.trim() }" gives ${ option } a value, which the test does not read` };
			}
			continue;
		}
		const value = joined ? joined[ 2 ] : args[ ++i ];
		if ( ! value ) {
			return { problem: `"${ part.trim() }" has ${ option } without a value` };
		}
		if ( kind === 'value' ) {
			if ( value === '[' ) {
				// A subarg list, such as browserify's -t [ babelify ]
				while ( i < args.length && args[ i ] !== ']' ) {
					i++;
				}
				if ( i >= args.length ) {
					return { problem: `"${ part.trim() }" has a "[" without "]"` };
				}
			}
		} else {
			// One spelling per file, so that two writers of one file match:
			// ./a.css and a/../a.css name a.css
			const written = kind === 'output-path' ? value.replace( /\/+$/, '' ) : value;
			const canonical = path.posix.normalize( written );
			if ( canonical === '..' || canonical.indexOf( '../' ) === 0 || path.posix.isAbsolute( canonical ) ) {
				return { problem: `"${ part.trim() }" writes ${ written }, which is outside the plugin folder` };
			}
			if ( written !== canonical ) {
				return { problem: `"${ part.trim() }" writes ${ written }; write the path as ${ canonical }` };
			}
			if ( kind === 'output-path' ) {
				outputPath = written;
			} else {
				outputs.push( written );
			}
		}
	}
	if ( tokens[ 0 ] === 'wp-scripts' ) {
		// wp-scripts names each output after its entry file, in the
		// output path (default build/).
		inputs.forEach( ( input ) => {
			const name = path.posix.basename( input ).replace( /\.[^.]+$/, '' );
			const dir = outputPath || 'build';
			outputs.push( `${ dir }/${ name }.js`, `${ dir }/${ name }.asset.php` );
		} );
	}
	if ( inputs.length === 0 ) {
		return { problem: `"${ part.trim() }" names no input file the test can read` };
	}
	if ( outputs.length === 0 ) {
		return { problem: `"${ part.trim() }" writes no file the test can read (-o, --output or --output-path)` };
	}
	return { tool: tokens[ 0 ], bundler: tool.bundler, inputs, outputs };
}

/**
 * The tool commands a script runs, through its `npm run` commands.
 *
 * @param {string}   name    Script name.
 * @param {Object}   scripts package.json scripts.
 * @param {string[]} [seen]  Scripts on the current path (loop guard).
 * @return {{commands: Object[], problems: string[]}} Tool commands and problems.
 */
function scriptCommands( name, scripts, seen = [] ) {
	if ( ! Object.prototype.hasOwnProperty.call( scripts, name ) ) {
		return { commands: [], problems: [ `package.json has no script "${ name }"` ] };
	}
	if ( seen.indexOf( name ) !== -1 ) {
		return { commands: [], problems: [ `the script "${ name }" runs itself` ] };
	}
	const commands = [];
	const problems = [];
	scripts[ name ].split( '&&' ).forEach( ( part ) => {
		const command = parseCommand( part );
		if ( command.problem ) {
			problems.push( `package.json "${ name }": ${ command.problem }` );
		} else if ( command.run ) {
			const nested = scriptCommands( command.run, scripts, seen.concat( name ) );
			commands.push( ...nested.commands );
			problems.push( ...nested.problems );
		} else {
			commands.push( { script: name, ...command } );
		}
	} );
	return { commands, problems };
}

/**
 * The scripts that "npm run build" runs, itself included.
 *
 * @param {Object} scripts package.json scripts.
 * @return {Set<string>} Script names.
 */
function scriptsRunByBuild( scripts ) {
	const found = new Set();
	const visit = ( name ) => {
		if ( found.has( name ) || ! Object.prototype.hasOwnProperty.call( scripts, name ) ) {
			return;
		}
		found.add( name );
		scripts[ name ].split( '&&' ).forEach( ( part ) => {
			const run = /^\s*npm run (\S+)\s*$/.exec( part );
			if ( run ) {
				visit( run[ 1 ] );
			}
		} );
	};
	visit( 'build' );
	return found;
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
		ast = parseSync( source, {
			filename: rel,
			babelrc: false,
			configFile: false,
			sourceType: 'unambiguous',
			parserOpts: { plugins: [ 'jsx' ] },
		} );
	} catch ( error ) {
		// Babel starts the message with the absolute file name.
		const reason = error.message.split( '\n' )[ 0 ].replace( /^.*\.(js|jsx|mjs|cjs): /, '' );
		return { specifiers, problems: [ `${ rel }: Babel cannot parse it (${ reason })` ] };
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

/**
 * Compares BUILD.txt with package.json and the code.
 *
 * @param {string} buildTxt    BUILD.txt.
 * @param {Object} packageJson package.json, parsed.
 * @param {Object} files       The project.
 * @return {{problems: string[], entries: Object[]}} Every disagreement, and
 *         the entries with their `commands`, `expected` sources (a Map) and
 *         `matched` sources (a Set).
 */
function checkBuildTxt( buildTxt, packageJson, files ) {
	const scripts = packageJson.scripts || {};
	const { entries, problems } = parseBuildTxt( buildTxt );
	const runByBuild = scriptsRunByBuild( scripts );
	const allOutputs = new Set();
	entries.forEach( ( entry ) => entry.outputs.forEach( ( output ) => allOutputs.add( output ) ) );

	// Every file that a build:* script, or a script that "npm run build"
	// runs, writes is an Output: of some entry. scriptCommands() follows
	// each `npm run`, so a helper without a build: name is read too.
	const scanned = new Set( Object.keys( scripts ).filter( ( name ) => /^build(:|$)/.test( name ) ) );
	runByBuild.forEach( ( name ) => scanned.add( name ) );
	// Each output has one writer: a second script that writes a listed
	// output would replace the file that its entry documents.
	const writers = new Map();
	scanned.forEach( ( name ) => {
		const { commands, problems: scriptProblems } = scriptCommands( name, scripts );
		problems.push( ...scriptProblems );
		commands.forEach( ( command ) => {
			command.outputs.forEach( ( output ) => {
				if ( ! allOutputs.has( output ) ) {
					problems.push( `package.json "${ command.script }" writes ${ output }, which is not an Output: in BUILD.txt` );
				}
				if ( ! writers.has( output ) ) {
					writers.set( output, new Set() );
				}
				writers.get( output ).add( command.script );
			} );
		} );
	} );
	writers.forEach( ( names, output ) => {
		if ( names.size > 1 ) {
			const list = Array.from( names ).sort().map( ( name ) => `"${ name }"` ).join( ', ' );
			problems.push( `package.json: more than one script writes ${ output } (${ list })` );
		}
	} );

	entries.forEach( ( entry ) => {
		const label = `BUILD.txt entry for ${ entry.outputs.join( ', ' ) || `line ${ entry.line }` }`;
		entry.expected = new Map();
		entry.matched = new Set();
		if ( ! entry.command ) {
			return;
		}
		if ( ! Object.prototype.hasOwnProperty.call( scripts, entry.command ) ) {
			problems.push( `${ label }: Command "npm run ${ entry.command }" names a script that is not in package.json` );
			return;
		}
		if ( ! runByBuild.has( entry.command ) ) {
			problems.push( `${ label }: "npm run build" does not run "${ entry.command }"` );
		}
		const script = scripts[ entry.command ];
		if ( entry.commandCopy ) {
			const copy = entry.commandCopy.replace( /^\(/, '' );
			const rest = copy.slice( script.length );
			if ( copy.indexOf( script ) !== 0 || ! /^[),]/.test( rest ) ) {
				problems.push( `${ label }: the copy of the command "(${ copy }" does not start with the script "${ script }"` );
			}
		}

		const { commands, problems: scriptProblems } = scriptCommands( entry.command, scripts );
		problems.push( ...scriptProblems );
		entry.commands = commands;

		// The Output: lines are the files the command writes.
		const written = new Set();
		commands.forEach( ( command ) => command.outputs.forEach( ( output ) => written.add( output ) ) );
		written.forEach( ( output ) => {
			if ( entry.outputs.indexOf( output ) === -1 ) {
				problems.push( `${ label }: "npm run ${ entry.command }" writes ${ output }, which is not an Output: of this entry` );
			}
		} );
		entry.outputs.forEach( ( output ) => {
			if ( ! written.has( output ) ) {
				problems.push( `${ label }: Output: ${ output } is not a file that "npm run ${ entry.command }" writes` );
			}
		} );

		// The real source files of the entry.
		commands.forEach( ( command ) => {
			command.inputs.forEach( ( input ) => {
				if ( ! command.bundler ) {
					entry.expected.set( input, `an input of ${ command.tool }` );
					return;
				}
				const closure = importClosure( input, files );
				problems.push( ...closure.problems );
				closure.files.forEach( ( importer, rel ) => {
					if ( ! entry.expected.has( rel ) ) {
						entry.expected.set( rel, importer ? `imported by ${ importer }` : `the entry file of ${ command.tool }` );
					}
				} );
			} );
		} );

		// The Source: lines match those files, in both directions.
		entry.sources.forEach( ( pattern ) => {
			const matched = expandSource( pattern, files );
			if ( matched === null ) {
				problems.push( `${ label }: Source: ${ pattern } has a glob form the test does not read (only * inside a part)` );
				return;
			}
			if ( matched.length === 0 ) {
				problems.push( `${ label }: Source: ${ pattern } matches no file` );
				return;
			}
			matched.forEach( ( rel ) => {
				entry.matched.add( rel );
				if ( commands.length && ! entry.expected.has( rel ) ) {
					problems.push( `${ label }: Source: ${ pattern } lists ${ rel }, which is not a source file of "npm run ${ entry.command }" (nothing imports it)` );
				}
			} );
		} );
		entry.expected.forEach( ( why, rel ) => {
			if ( ! entry.matched.has( rel ) ) {
				problems.push( `${ label }: no Source: line lists ${ rel } (${ why })` );
			}
		} );
	} );
	// A file in both bundles reports the same import problem twice.
	return { problems: Array.from( new Set( problems ) ), entries };
}

const readBuildTxt = () => fs.readFileSync( path.join( ROOT, 'BUILD.txt' ), 'utf8' );
const readPackageJson = () => JSON.parse( fs.readFileSync( path.join( ROOT, 'package.json' ), 'utf8' ) );

/**
 * BUILD.txt with one line replaced, for the control tests.
 *
 * @param {string} text    BUILD.txt.
 * @param {string} line    A whole line that must be in the text once.
 * @param {string} replace The new line or lines ('' removes the line).
 * @return {string} The changed text.
 */
function plant( text, line, replace ) {
	const lines = text.split( /\r?\n/ );
	const index = lines.indexOf( line );
	if ( index === -1 || lines.lastIndexOf( line ) !== index ) {
		throw new Error( `the plant needs "${ line }" once in BUILD.txt` );
	}
	lines.splice( index, 1, ...( replace === '' ? [] : replace.split( '\n' ) ) );
	return lines.join( '\n' );
}

describe( 'BUILD.txt names the real source files of each compiled file (#442)', () => {
	const buildTxt = readBuildTxt();
	const packageJson = readPackageJson();
	const result = checkBuildTxt( buildTxt, packageJson, project() );
	const entryFor = ( output ) => result.entries.find( ( entry ) => entry.outputs.indexOf( output ) !== -1 );

	it( 'reads every entry and both bundles', () => {
		// A change to the entry form must not empty the scan.
		expect( result.entries.map( ( entry ) => entry.command ) ).toEqual(
			expect.arrayContaining( [
				'build:js:editor',
				'build:block',
				'build:js:admin',
				'build:css:editor',
				'build:css:frontend',
				'build:css:admin',
			] )
		);
		const editor = entryFor( 'assets/js/block-editor.min.js' );
		const block = entryFor( 'blocks/typography-stylist/build/index.js' );
		expect( editor.commands.map( ( command ) => command.tool ) ).toEqual( [ 'browserify' ] );
		expect( block.commands.map( ( command ) => command.tool ) ).toEqual( [ 'wp-scripts' ] );
		// Control: the import scan follows files through the bundle.
		expect( editor.expected.get( 'assets/js/inline-editor/sanitize.js' ) ).toMatch( /^imported by / );
		expect( block.expected.has( 'blocks/typography-stylist/qft-state.js' ) ).toBe( true );
		expect( block.expected.has( 'assets/js/theme-look.js' ) ).toBe( true );
		expect( editor.expected.size ).toBeGreaterThanOrEqual( 25 );
		expect( block.expected.size ).toBeGreaterThanOrEqual( 60 );
	} );

	it( 'BUILD.txt, package.json and the imports agree', () => {
		expect( result.problems ).toEqual( [] );
	} );

	describe( 'control: a planted change of each kind fails', () => {
		const files = project();
		const check = ( text, pkg = packageJson, tree = files ) => checkBuildTxt( text, pkg, tree ).problems;

		it( 'a Source: path or glob that matches no file', () => {
			const text = plant(
				buildTxt,
				'Source:  assets/js/span-attributes.js',
				'Source:  assets/js/span-attributes.js\nSource:  assets/js/no-such-file.js\nSource:  assets/js/no-such-folder/*.js'
			);
			expect( check( text ) ).toEqual( [
				'BUILD.txt entry for assets/js/block-editor.min.js: Source: assets/js/no-such-file.js matches no file',
				'BUILD.txt entry for assets/js/block-editor.min.js: Source: assets/js/no-such-folder/*.js matches no file',
			] );
		} );

		it( 'a Source: line that names a compiled file matches no file', () => {
			const text = plant( buildTxt, 'Source:  assets/css/frontend.css', 'Source:  assets/css/frontend.css\nSource:  assets/css/frontend.min.css' );
			expect( check( text ) ).toEqual( [
				'BUILD.txt entry for assets/css/frontend.min.css: Source: assets/css/frontend.min.css matches no file',
			] );
		} );

		it( 'a build:* script that writes a file that is not an Output: (-o, --output, --output-path)', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css' ] += ' && npm run build:css:print';
			pkg.scripts[ 'build:css:print' ] = 'cleancss -o assets/css/print.min.css assets/css/frontend.css';
			pkg.scripts[ 'build:js:admin' ] = pkg.scripts[ 'build:js:admin' ].replace( '--output assets/js/admin-page.min.js', '--output assets/js/admin.min.js' );
			pkg.scripts[ 'build:block' ] = pkg.scripts[ 'build:block' ].replace( '--output-path=blocks/typography-stylist/build', '--output-path=blocks/typography-stylist/dist' );
			expect( check( buildTxt, pkg ) ).toEqual( [
				'package.json "build:block" writes blocks/typography-stylist/dist/index.js, which is not an Output: in BUILD.txt',
				'package.json "build:block" writes blocks/typography-stylist/dist/index.asset.php, which is not an Output: in BUILD.txt',
				'package.json "build:js:admin" writes assets/js/admin.min.js, which is not an Output: in BUILD.txt',
				'package.json "build:css:print" writes assets/css/print.min.css, which is not an Output: in BUILD.txt',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: the copy of the command "(wp-scripts build blocks/typography-stylist/index.js --output-path=blocks/typography-stylist/build)" does not start with the script "wp-scripts build blocks/typography-stylist/index.js --output-path=blocks/typography-stylist/dist"',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: "npm run build:block" writes blocks/typography-stylist/dist/index.js, which is not an Output: of this entry',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: "npm run build:block" writes blocks/typography-stylist/dist/index.asset.php, which is not an Output: of this entry',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: Output: blocks/typography-stylist/build/index.js is not a file that "npm run build:block" writes',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: Output: blocks/typography-stylist/build/index.asset.php is not a file that "npm run build:block" writes',
				'BUILD.txt entry for assets/js/admin-page.min.js: the copy of the command "(terser assets/js/admin-page.js --compress --mangle --output assets/js/admin-page.min.js)" does not start with the script "terser assets/js/admin-page.js --compress --mangle --output assets/js/admin.min.js"',
				'BUILD.txt entry for assets/js/admin-page.min.js: "npm run build:js:admin" writes assets/js/admin.min.js, which is not an Output: of this entry',
				'BUILD.txt entry for assets/js/admin-page.min.js: Output: assets/js/admin-page.min.js is not a file that "npm run build:js:admin" writes',
			] );
		} );

		it( 'a build:* script whose output or tool the test cannot read', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css:print' ] = 'sass assets/css/print.scss assets/css/print.min.css';
			pkg.scripts[ 'build:css:copy' ] = 'cleancss assets/css/frontend.css > assets/css/copy.min.css';
			expect( check( buildTxt, pkg ) ).toEqual( [
				'package.json "build:css:print": the test does not know the tool "sass" (add it to TOOLS in __tests__/build-txt.test.js)',
				'package.json "build:css:copy": "cleancss assets/css/frontend.css > assets/css/copy.min.css" has a shell form the test does not read',
			] );
		} );

		it( 'a Command: that names a script that is not in package.json', () => {
			const text = plant( buildTxt, 'Command: npm run build:css:admin', 'Command: npm run build:css:settings' );
			expect( check( text ) ).toEqual( [
				'BUILD.txt entry for assets/css/admin-page.min.css: Command "npm run build:css:settings" names a script that is not in package.json',
			] );
		} );

		it( 'a Command: that "npm run build" does not run', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css' ] = pkg.scripts[ 'build:css' ].replace( ' && npm run build:css:admin', '' );
			expect( check( buildTxt, pkg ) ).toEqual( [
				'BUILD.txt entry for assets/css/admin-page.min.css: "npm run build" does not run "build:css:admin"',
			] );
		} );

		it( 'a source file of a bundle that no Source: line lists (inline editor and block)', () => {
			let text = plant( buildTxt, 'Source:  assets/js/span-attributes.js', '' );
			text = plant( text, 'Source:  blocks/typography-stylist/qft/*.js', '' );
			const problems = check( text );
			expect( problems[ 0 ] ).toBe(
				'BUILD.txt entry for assets/js/block-editor.min.js: no Source: line lists assets/js/span-attributes.js (imported by assets/js/inline-editor/apply-features.js)'
			);
			// Each file of qft/ is reported once, with the file that imports it.
			const block = 'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: no Source: line lists ';
			const qftFiles = files.list( 'blocks/typography-stylist/qft' ).filter( ( entry ) => ! entry.dir ).map( ( entry ) => entry.name );
			expect( qftFiles.length ).toBeGreaterThanOrEqual( 8 );
			expect( problems.slice( 1 ).map( ( problem ) => problem.replace( / \(imported by [^)]+\)$/, '' ) ).sort() ).toEqual(
				qftFiles.map( ( name ) => `${ block }blocks/typography-stylist/qft/${ name }` ).sort()
			);
		} );

		it( 'a new shared module that a bundle imports and BUILD.txt does not list', () => {
			const editorEntry = files.read( 'assets/js/block-editor.js' );
			const tree = project( {
				'assets/js/block-editor.js': `${ editorEntry }\nconst { shout } = require( './new-shared' );\n`,
				'assets/js/new-shared.js': "module.exports = { shout: require( './inline-editor/new-helper' ) };\n",
				'assets/js/inline-editor/new-helper.js': 'module.exports = () => {};\n',
			} );
			// The glob inline-editor/*.js already lists new-helper.js.
			expect( check( buildTxt, packageJson, tree ) ).toEqual( [
				'BUILD.txt entry for assets/js/block-editor.min.js: no Source: line lists assets/js/new-shared.js (imported by assets/js/block-editor.js)',
			] );
		} );

		it( 'a Source: line that lists a file nothing imports (path and glob)', () => {
			const text = plant( buildTxt, 'Source:  assets/js/convert-capability.js', 'Source:  assets/js/convert-capability.js\nSource:  assets/js/admin-export.js' );
			const tree = project( { 'blocks/typography-stylist/qft/unused.js': 'export default 1;\n' } );
			expect( check( text, packageJson, tree ) ).toEqual( [
				'BUILD.txt entry for assets/js/block-editor.min.js: Source: assets/js/admin-export.js lists assets/js/admin-export.js, which is not a source file of "npm run build:js:editor" (nothing imports it)',
				'BUILD.txt entry for blocks/typography-stylist/build/index.js, blocks/typography-stylist/build/index.asset.php: Source: blocks/typography-stylist/qft/*.js lists blocks/typography-stylist/qft/unused.js, which is not a source file of "npm run build:block" (nothing imports it)',
			] );
		} );

		it( 'an import the test cannot read', () => {
			const tree = project( {
				'blocks/typography-stylist/qft-state.js': [
					files.read( 'blocks/typography-stylist/qft-state.js' ),
					'const name = "./utils";',
					'const dynamic = require( name );',
					'const lazy = import( "./save" );',
					'const load = require;',
					'const built = require( "./build/index.js" );',
					'const gone = require( "./no-such-module" );',
				].join( '\n' ),
			} );
			const problems = check( buildTxt, packageJson, tree ).map( ( problem ) => problem.replace( /:\d+:/, ':N:' ) );
			expect( problems ).toEqual( [
				'blocks/typography-stylist/qft-state.js:N: require() without one literal string; the test cannot follow what it loads',
				'blocks/typography-stylist/qft-state.js:N: import() loads a module the test cannot follow',
				'blocks/typography-stylist/qft-state.js:N: require is used other than in a call (a typeof check or an alias); the test cannot follow what it loads',
				'blocks/typography-stylist/qft-state.js: "./build/index.js" is a compiled file or a package folder',
				'blocks/typography-stylist/qft-state.js: "./no-such-module" resolves to no file',
			] );
		} );

		it( 'a file Babel cannot parse, and an entry field the test does not know', () => {
			const tree = project( { 'assets/js/text-case.js': 'module.exports = {' } );
			const text = plant( buildTxt, 'Source:  assets/css/admin-page.css', 'Sources: assets/css/admin-page.css' );
			const problems = check( text, packageJson, tree );
			expect( problems[ 0 ] ).toMatch( /^BUILD\.txt:\d+: "Sources:" is not an entry field/ );
			expect( problems.filter( ( problem ) => /^the BUILD\.txt entry at line \d+ has no Source: line$/.test( problem ) ) ).toHaveLength( 1 );
			expect( problems ).toContain( 'BUILD.txt entry for assets/css/admin-page.min.css: no Source: line lists assets/css/admin-page.css (an input of cleancss)' );
			expect( problems.some( ( problem ) => /^assets\/js\/text-case\.js: Babel cannot parse it/.test( problem ) ) ).toBe( true );
		} );

		it( 'an option that the test does not read, such as one that writes another file', () => {
			// terser --source-map also writes <output>.map, which no Output: lists
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:js:admin' ] += ' --source-map';
			expect( check( buildTxt, pkg ) ).toContain(
				`package.json "build:js:admin": "${ pkg.scripts[ 'build:js:admin' ] }" has the option --source-map, which the test does not read (add it to TOOLS in __tests__/build-txt.test.js)`
			);
		} );

		it( 'an argument that is not an option and not an input file the test reads', () => {
			// An input with another extension would be dropped from the sources
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:js:admin' ] = pkg.scripts[ 'build:js:admin' ].replace( 'assets/js/admin-page.js', 'assets/js/admin-page.ts' );
			expect( check( buildTxt, pkg ) ).toContain(
				`package.json "build:js:admin": "${ pkg.scripts[ 'build:js:admin' ] }" has the argument assets/js/admin-page.ts, which the test does not read as an input file`
			);
		} );

		it( 'an import that more than one file can satisfy', () => {
			// Browserify takes new-data.json before new-data/index.js; webpack's
			// order differs, so the test reads neither as the source
			const editorEntry = files.read( 'assets/js/block-editor.js' );
			const tree = project( {
				'assets/js/block-editor.js': `${ editorEntry }\nrequire( './new-data' );\n`,
				'assets/js/new-data.json': '{}\n',
				'assets/js/new-data/index.js': 'module.exports = 1;\n',
			} );
			expect( check( buildTxt, packageJson, tree ) ).toContain(
				'assets/js/block-editor.js: "./new-data" matches more than one file (assets/js/new-data.json, assets/js/new-data/index.js), and the bundlers do not resolve it in the same order'
			);
		} );

		it( 'an output that a second script writes again', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css' ] += ' && npm run css-override';
			pkg.scripts[ 'css-override' ] = 'cleancss -o assets/css/admin-page.min.css assets/css/frontend.css';
			expect( check( buildTxt, pkg ) ).toEqual( [
				'package.json: more than one script writes assets/css/admin-page.min.css ("build:css:admin", "css-override")',
			] );
		} );

		it( 'an output path that is not in canonical form', () => {
			// ./a.css and a.css are one file; only the canonical form is read
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css' ] += ' && npm run css-override';
			pkg.scripts[ 'css-override' ] = 'cleancss -o ./assets/css/admin-page.min.css assets/css/frontend.css';
			expect( check( buildTxt, pkg ) ).toContain(
				'package.json "css-override": "cleancss -o ./assets/css/admin-page.min.css assets/css/frontend.css" writes ./assets/css/admin-page.min.css; write the path as assets/css/admin-page.min.css'
			);
		} );

		it( 'an output path outside the plugin folder', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:block' ] = pkg.scripts[ 'build:block' ].replace( '--output-path=blocks/typography-stylist/build', '--output-path=..' );
			expect( check( buildTxt, pkg ) ).toContain(
				`package.json "build:block": "${ pkg.scripts[ 'build:block' ] }" writes .., which is outside the plugin folder`
			);
		} );

		it( 'an import of a folder whose package.json can name another main file', () => {
			// Browserify and webpack load the folder's "main", not index.js
			const editorEntry = files.read( 'assets/js/block-editor.js' );
			const tree = project( {
				'assets/js/block-editor.js': `${ editorEntry }\nrequire( './new-folder' );\n`,
				'assets/js/new-folder/package.json': '{ "main": "custom.js" }\n',
				'assets/js/new-folder/custom.js': 'module.exports = 1;\n',
				'assets/js/new-folder/index.js': 'module.exports = 2;\n',
			} );
			expect( check( buildTxt, packageJson, tree ) ).toContain(
				'assets/js/block-editor.js: "./new-folder" is a folder with a package.json, whose "main" the test does not read'
			);
		} );

		it( 'a file written by a script that "npm run build" reaches without a build: name', () => {
			const pkg = JSON.parse( JSON.stringify( packageJson ) );
			pkg.scripts[ 'build:css' ] += ' && npm run css-print';
			pkg.scripts[ 'css-print' ] = 'cleancss -o assets/css/print.min.css assets/css/frontend.css';
			expect( check( buildTxt, pkg ) ).toEqual( [
				'package.json "css-print" writes assets/css/print.min.css, which is not an Output: in BUILD.txt',
			] );
		} );
	} );
} );
