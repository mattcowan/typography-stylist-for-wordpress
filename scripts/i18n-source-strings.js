/**
 * Reads the translatable strings from the PHP and JavaScript source, and the
 * scripts that the plugin loads with translations (#374).
 *
 * scripts/__tests__/i18n-catalogs.test.js uses this to compare the code with
 * the committed catalogs, in CI, where there is no WP-CLI and no build. It
 * reads each call as `wp i18n make-pot` does, and reports each call whose
 * text make-pot leaves out.
 *
 * JavaScript goes through Babel. PHP goes through the small tokenizer below,
 * because no PHP parser is in package.json: it knows comments, strings,
 * heredocs and the text outside `<?php … ?>`, so a string in a comment is
 * not a string in the code.
 */
const { types } = require( '@babel/core' );
const { parseJs } = require( './source-files' );

/**
 * The translation functions, with what each argument is. The same functions
 * as make-pot, without the deprecated ones.
 */
const SIGNATURES = {
	text: [ 'text', 'domain' ],
	context: [ 'text', 'context', 'domain' ],
	plural: [ 'text', 'plural', 'number', 'domain' ],
	pluralContext: [ 'text', 'plural', 'number', 'context', 'domain' ],
	noop: [ 'text', 'plural', 'domain' ],
	noopContext: [ 'text', 'plural', 'context', 'domain' ],
};
const JS_FUNCTIONS = {
	__: SIGNATURES.text,
	_x: SIGNATURES.context,
	_n: SIGNATURES.plural,
	_nx: SIGNATURES.pluralContext,
};
const PHP_FUNCTIONS = {
	...JS_FUNCTIONS,
	_e: SIGNATURES.text,
	esc_html__: SIGNATURES.text,
	esc_html_e: SIGNATURES.text,
	esc_attr__: SIGNATURES.text,
	esc_attr_e: SIGNATURES.text,
	esc_xml__: SIGNATURES.text,
	esc_xml_e: SIGNATURES.text,
	_ex: SIGNATURES.context,
	esc_html_x: SIGNATURES.context,
	esc_attr_x: SIGNATURES.context,
	esc_xml_x: SIGNATURES.context,
	_n_noop: SIGNATURES.noop,
	_nx_noop: SIGNATURES.noopContext,
};

const PHP_ESCAPES = { n: '\n', r: '\r', t: '\t', v: '\v', e: '\x1b', f: '\f', $: '$', '"': '"', '\\': '\\' };

// The tokens of each PHP text, read once (see phpCalls())
const PHP_TOKENS = new Map();

// The context that make-pot gives to each text of a block.json file
const BLOCK_JSON_CONTEXTS = { title: 'block title', description: 'block description', keywords: 'block keyword' };

// The plugin headers that make-pot adds to the template
const PLUGIN_HEADERS = [ 'Plugin Name', 'Plugin URI', 'Description', 'Author', 'Author URI' ];

/**
 * The value of a PHP string in quotes.
 *
 * @param {string} raw The string with its quotes.
 * @return {?string} The value; null when it contains a variable.
 */
function phpStringValue( raw ) {
	const body = raw.slice( 1, -1 );
	if ( raw[ 0 ] === "'" ) {
		return body.replace( /\\([\\'])/g, '$1' );
	}
	if ( /(^|[^\\])(\\\\)*(\$[A-Za-z_{]|\{\$)/.test( body ) ) {
		return null;
	}
	// An escape such as \xE2 is one byte, and a character can have three
	const bytes = ( text ) => Buffer.from( text, 'utf8' ).toString( 'latin1' );
	const value = bytes( body ).replace(
		/\\(?:([nrtvef$"\\])|x([0-9A-Fa-f]{1,2})|u\{([0-9A-Fa-f]+)\}|([0-7]{1,3}))/g,
		( match, char, hex, unicode, octal ) => {
			if ( char !== undefined ) {
				return PHP_ESCAPES[ char ];
			}
			return unicode !== undefined
				? bytes( String.fromCodePoint( parseInt( unicode, 16 ) ) )
				: String.fromCharCode( hex !== undefined ? parseInt( hex, 16 ) : parseInt( octal, 8 ) );
		}
	);
	return Buffer.from( value, 'latin1' ).toString( 'utf8' );
}

/**
 * The tokens of a PHP file, without the comments, the white space and the
 * text outside `<?php … ?>`.
 *
 * @param {string} source PHP.
 * @return {{type: string, value: ?string, line: number}[]} `type` is 'name',
 *         'variable', 'string' (value null when it contains a variable),
 *         'number' or 'punctuation'.
 * @throws {Error} When a string or a comment does not end.
 */
function phpTokens( source ) {
	const TOKEN = new RegExp(
		[
			'(?<space>\\s+)',
			'(?<close>\\?>)',
			'(?<lineComment>(?://|#(?!\\[))(?:(?!\\?>)[^\\r\\n])*)',
			'(?<comment>/\\*[^]*?\\*/)',
			"(?<single>'(?:[^'\\\\]|\\\\[^])*')",
			'(?<double>"(?:[^"\\\\]|\\\\[^])*")',
			'(?<heredoc><<<[ \\t]*(?:"(?<quoted>\\w+)"|\'(?<nowdoc>\\w+)\'|(?<bare>\\w+))\\r?\\n)',
			'(?<shell>`(?:[^`\\\\]|\\\\[^])*`)',
			'(?<variable>\\$[A-Za-z_\\u0080-\\uffff][\\w\\u0080-\\uffff]*)',
			'(?<name>\\\\?[A-Za-z_\\u0080-\\uffff][\\w\\u0080-\\uffff\\\\]*)',
			'(?<number>\\d[\\w.]*)',
			'(?<unended>[\'"`]|/\\*)',
			'(?<punctuation>\\?->|->|::|[^])',
		].join( '|' ),
		'y'
	);
	const tokens = [];
	let line = 1;
	let at = 0;
	const move = ( end ) => {
		line += source.slice( at, end ).split( '\n' ).length - 1;
		at = end;
	};
	const skipText = () => {
		const open = /<\?(?:php\b|=)/g;
		open.lastIndex = at;
		const match = open.exec( source );
		move( match ? open.lastIndex : source.length );
	};

	skipText();
	while ( at < source.length ) {
		TOKEN.lastIndex = at;
		const match = TOKEN.exec( source );
		const { groups } = match;
		const start = line;
		if ( groups.unended ) {
			throw new Error( `line ${ line }: ${ groups.unended } has no end` );
		}
		move( TOKEN.lastIndex );
		if ( groups.close ) {
			skipText();
		} else if ( groups.heredoc ) {
			const end = new RegExp( `^[ \\t]*${ groups.quoted || groups.nowdoc || groups.bare }\\b`, 'mg' );
			end.lastIndex = at;
			if ( ! end.exec( source ) ) {
				throw new Error( `line ${ start }: the heredoc has no end` );
			}
			move( end.lastIndex );
			tokens.push( { type: 'string', value: null, line: start } );
		} else if ( groups.single || groups.double ) {
			tokens.push( { type: 'string', value: phpStringValue( match[ 0 ] ), line: start } );
		} else if ( groups.shell ) {
			tokens.push( { type: 'string', value: null, line: start } );
		} else {
			const type = [ 'variable', 'name', 'number', 'punctuation' ].find( ( name ) => groups[ name ] !== undefined );
			if ( type ) {
				tokens.push( { type, value: type === 'name' ? match[ 0 ].replace( /^\\/, '' ) : match[ 0 ], line: start } );
			}
		}
	}
	return tokens;
}

/**
 * The calls to some PHP functions, also the calls inside another call.
 * Methods and function declarations with the same name are not calls.
 *
 * @param {string}   source PHP.
 * @param {string[]} names  Function names.
 * @return {{name: string, line: number, args: Object[][]}[]} Each call, with
 *         the tokens of each argument.
 */
function phpCalls( source, names ) {
	if ( ! PHP_TOKENS.has( source ) ) {
		PHP_TOKENS.set( source, phpTokens( source ) );
	}
	const tokens = PHP_TOKENS.get( source );
	const is = ( token, value ) => Boolean( token ) && token.type === 'punctuation' && token.value === value;
	const calls = [];
	tokens.forEach( ( token, index ) => {
		const before = tokens[ index - 1 ];
		if (
			token.type !== 'name' ||
			! names.includes( token.value ) ||
			! is( tokens[ index + 1 ], '(' ) ||
			[ '->', '?->', '::' ].some( ( operator ) => is( before, operator ) ) ||
			( before && before.type === 'name' && [ 'function', 'new' ].includes( before.value ) )
		) {
			return;
		}
		const args = [ [] ];
		let depth = 1;
		for ( let i = index + 2; i < tokens.length; i++ ) {
			const value = tokens[ i ].type === 'punctuation' ? tokens[ i ].value : '';
			if ( [ '(', '[', '{' ].includes( value ) ) {
				depth++;
			} else if ( [ ')', ']', '}' ].includes( value ) ) {
				depth--;
			}
			if ( depth === 0 ) {
				break;
			}
			if ( value === ',' && depth === 1 ) {
				args.push( [] );
			} else {
				args[ args.length - 1 ].push( tokens[ i ] );
			}
		}
		calls.push( { name: token.value, line: token.line, args: args.filter( ( arg ) => arg.length ) } );
	} );
	return calls;
}

/**
 * The text of a PHP argument, read as make-pot reads it: one string, or
 * strings joined with `.`.
 *
 * @param {Object[]} [arg] Tokens.
 * @return {{text: ?string, hasText: boolean}} The text, or null; and whether
 *         a string is directly in the argument (not in brackets).
 */
function phpText( arg = [] ) {
	let depth = 0;
	const direct = arg.filter( ( token ) => {
		const value = token.type === 'punctuation' ? token.value : '';
		depth -= [ ')', ']', '}' ].includes( value ) ? 1 : 0;
		const isDirect = depth === 0;
		depth += [ '(', '[', '{' ].includes( value ) ? 1 : 0;
		return isDirect;
	} );
	const isText = arg.length % 2 === 1 && arg.every( ( token, index ) => ( index % 2 ? token.type === 'punctuation' && token.value === '.' : token.type === 'string' && token.value !== null ) );
	return {
		text: isText ? arg.filter( ( token ) => token.type === 'string' ).map( ( token ) => token.value ).join( '' ) : null,
		hasText: direct.some( ( token ) => token.type === 'string' ),
	};
}

/**
 * The text of a JavaScript argument, read as make-pot reads it: one string
 * or one template literal without expressions. `'a' + 'b'` is not a text.
 *
 * @param {Object} [arg] Babel node.
 * @return {{text: ?string, hasText: boolean}} The text, or null; and whether
 *         the argument is an expression that is made for text (not only a
 *         variable, a property or the result of a call).
 */
function jsText( arg ) {
	if ( ! arg ) {
		return { text: null, hasText: false };
	}
	if ( arg.type === 'StringLiteral' ) {
		return { text: arg.value, hasText: true };
	}
	if ( arg.type === 'TemplateLiteral' ) {
		return { text: arg.expressions.length ? null : arg.quasis[ 0 ].value.cooked, hasText: true };
	}
	let hasText = false;
	if ( ! [ 'Identifier', 'MemberExpression', 'OptionalMemberExpression', 'CallExpression', 'OptionalCallExpression' ].includes( arg.type ) ) {
		types.traverseFast( arg, ( node ) => {
			hasText = hasText || node.type === 'StringLiteral' || node.type === 'TemplateLiteral';
		} );
	}
	return { text: null, hasText };
}

/**
 * The calls to the translation functions in one file.
 *
 * @param {string} file   Path from the plugin root.
 * @param {string} source Its text.
 * @return {{line: number, name: string, roles: string[], args: Object[]}[]}
 *         Each call, with what each argument is and its text.
 */
function translationCalls( file, source ) {
	if ( file.endsWith( '.php' ) ) {
		return phpCalls( source, Object.keys( PHP_FUNCTIONS ) ).map( ( { name, line, args } ) => ( {
			line,
			name,
			roles: PHP_FUNCTIONS[ name ],
			args: args.map( phpText ),
		} ) );
	}
	const calls = [];
	// A file that names none of the functions does not need the parser
	if ( ! /(^|[^\w$])(__|_x|_n|_nx)(?![\w$])/.test( source ) ) {
		return calls;
	}
	types.traverseFast( parseJs( file, source ), ( node ) => {
		if ( node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression' ) {
			return;
		}
		// __( … ), or a property: wp.i18n.__( … )
		const callee = node.callee.property && ! node.callee.computed ? node.callee.property : node.callee;
		const name = callee.type === 'Identifier' ? callee.name : '';
		if ( Object.prototype.hasOwnProperty.call( JS_FUNCTIONS, name ) ) {
			calls.push( { line: node.loc.start.line, name, roles: JS_FUNCTIONS[ name ], args: node.arguments.map( jsText ) } );
		}
	} );
	return calls;
}

/**
 * The strings of a block.json file.
 *
 * @param {string} file   Path from the plugin root.
 * @param {string} source Its text.
 * @return {Object[]} Strings, see sourceStrings().
 */
function blockJsonStrings( file, source ) {
	const metadata = JSON.parse( source );
	return Object.keys( BLOCK_JSON_CONTEXTS ).flatMap( ( field ) =>
		[].concat( metadata[ field ] || [] ).map( ( msgid ) => ( {
			msgctxt: BLOCK_JSON_CONTEXTS[ field ],
			msgid,
			msgidPlural: null,
			where: file,
		} ) )
	);
}

/**
 * The strings of the plugin header in a PHP file.
 *
 * @param {string} file   Path from the plugin root.
 * @param {string} source Its text.
 * @return {Object[]} Strings, see sourceStrings(); none without a header.
 */
function pluginHeaderStrings( file, source ) {
	const read = ( header ) => ( source.match( new RegExp( `^[ \\t/*#]*${ header }:[ \\t]*(.+?)[ \\t]*\\r?$`, 'm' ) ) || [] )[ 1 ];
	if ( ! read( 'Plugin Name' ) ) {
		return [];
	}
	return PLUGIN_HEADERS.filter( read ).map( ( header ) => ( {
		msgctxt: null,
		msgid: read( header ),
		msgidPlural: null,
		where: `${ file } (${ header } header)`,
	} ) );
}

/**
 * The translatable strings of one source file.
 *
 * A call with only a variable as its text, as in a function that passes its
 * text on, has no string to translate and is left out.
 *
 * @param {string} file   Path from the plugin root.
 * @param {string} source Its text.
 * @param {string} domain The text domain of the catalog that covers it.
 * @return {{strings: Object[], problems: string[]}} `strings`: { msgctxt,
 *         msgid, msgidPlural, where }. `problems`: the calls whose text
 *         cannot be in the catalog, so it is never translated.
 */
function sourceStrings( file, source, domain ) {
	if ( file.endsWith( '.json' ) ) {
		return { strings: blockJsonStrings( file, source ), problems: [] };
	}
	const strings = file.endsWith( '.php' ) && ! file.includes( '/' ) ? pluginHeaderStrings( file, source ) : [];
	const problems = [];
	translationCalls( file, source ).forEach( ( { line, name, roles, args } ) => {
		const where = `${ file }:${ line }`;
		const arg = ( role ) => args[ roles.indexOf( role ) ] || { text: null, hasText: false };
		if ( ! arg( 'text' ).hasText ) {
			return;
		}
		const unread = [ 'text', 'plural', 'context' ].filter( ( role ) => roles.includes( role ) && arg( role ).text === null );
		if ( unread.length ) {
			problems.push( `${ where }: the ${ unread.join( ' and the ' ) } of ${ name }() is not one literal string, so it is in no template` );
		} else if ( arg( 'domain' ).text !== domain ) {
			problems.push( `${ where }: ${ name }( ${ JSON.stringify( arg( 'text' ).text ) } ) has the text domain ${ JSON.stringify( arg( 'domain' ).text ) }; this folder uses "${ domain }"` );
		} else if ( arg( 'text' ).text !== '' ) {
			strings.push( {
				msgctxt: arg( 'context' ).text,
				msgid: arg( 'text' ).text,
				msgidPlural: arg( 'plural' ).text,
				where,
			} );
		}
	} );
	return { strings, problems };
}

/**
 * The scripts that the plugin loads with translations: each
 * wp_set_script_translations() call, with the path that its handle has in
 * wp_register_script() or wp_enqueue_script(), or in a block.json file.
 *
 * @param {string[]} sourceFiles PHP and block.json files, from the plugin root.
 * @param {Object}   files       The project (scripts/source-files.js).
 * @return {{scripts: Object[], problems: string[]}} `scripts`: { script,
 *         domain, folder, where }, with paths from the plugin root.
 *         `problems`: the calls that cannot be read.
 */
function translatedScripts( sourceFiles, files ) {
	const calls = sourceFiles.filter( ( file ) => file.endsWith( '.php' ) ).flatMap( ( file ) =>
		phpCalls( files.read( file ), [ 'define', 'wp_register_script', 'wp_enqueue_script', 'wp_set_script_translations' ] ).map( ( call ) => ( { ...call, file } ) )
	);
	const named = ( ...names ) => calls.filter( ( call ) => names.includes( call.name ) );

	// define( 'X_URL', plugin_dir_url( __FILE__ ) ): the folder of that file
	const folders = new Map();
	named( 'define' ).forEach( ( { file, args } ) => {
		const value = ( args[ 1 ] || [] ).map( ( token ) => token.value ).join( '' );
		if ( /^plugin_dir_(url|path)\(__FILE__\)$/.test( value ) ) {
			folders.set( phpText( args[ 0 ] ).text, file.replace( /[^/]*$/, '' ) );
		}
	} );
	// X_URL . 'assets/js/file.js'
	const readPath = ( [ base, dot, ...rest ] = [] ) => {
		const { text } = phpText( rest );
		return text !== null && dot.value === '.' && folders.has( base.value ) ? folders.get( base.value ) + text : null;
	};

	const paths = new Map();
	named( 'wp_register_script', 'wp_enqueue_script' ).forEach( ( { args } ) => {
		const file = readPath( args[ 1 ] );
		if ( file !== null ) {
			paths.set( phpText( args[ 0 ] ).text, file );
		}
	} );
	// WordPress makes the handle of a block's script from the block name
	sourceFiles.filter( ( file ) => file.endsWith( 'block.json' ) ).forEach( ( file ) => {
		const { name, editorScript } = JSON.parse( files.read( file ) );
		if ( typeof editorScript === 'string' && editorScript.startsWith( 'file:./' ) ) {
			paths.set( `${ name.replace( '/', '-' ) }-editor-script`, file.replace( /[^/]*$/, '' ) + editorScript.slice( 'file:./'.length ) );
		}
	} );

	const scripts = [];
	const problems = [];
	named( 'wp_set_script_translations' ).forEach( ( { file, line, args } ) => {
		const where = `${ file }:${ line }`;
		const handle = phpText( args[ 0 ] ).text;
		const domain = phpText( args[ 1 ] ).text;
		const folder = readPath( args[ 2 ] );
		if ( ! paths.has( handle ) || domain === null || folder === null ) {
			problems.push( `${ where }: cannot read the script, the text domain or the languages folder of wp_set_script_translations( ${ JSON.stringify( handle ) } )` );
			return;
		}
		scripts.push( { script: paths.get( handle ).replace( /\.min\.js$/, '.js' ), domain, folder, where } );
	} );
	return { scripts, problems };
}

module.exports = { phpTokens, sourceStrings, translatedScripts };
