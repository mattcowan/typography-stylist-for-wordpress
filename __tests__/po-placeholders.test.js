/**
 * Translations use the same placeholders as their source strings (#514).
 *
 * A translation that drops `%s` hides a value (a font name, a count). A
 * translation that adds a placeholder makes PHP 8 `sprintf()` throw an
 * ArgumentCountError. A stray `%` in a format string is read as the start
 * of a placeholder: in PHP, "50 % de plus" reads an argument through
 * `% d`. This test reads every `.po` file of the four catalogs and fails
 * on each of these. It needs no gettext tools and no WP-CLI, and it
 * changes no file.
 *
 * Catalogs
 * --------
 * Every `*.po` file in CATALOG_FOLDERS, so a new locale is read with no
 * change here. The `.pot` templates have no translations and are not read.
 *
 * Parsing (parsePo)
 * -----------------
 * The files have CRLF line ends: `\r` is removed first. A string can
 * continue on `"…"` lines after its keyword. Escapes are decoded as gettext
 * does: one letter (`\"`, `\\`, `\n`, `\t`, `\r`, `\a`, `\b`, `\f`, `\v`),
 * octal (`\045` is `%`) and hexadecimal (`\x25`). `#,` lines give the flags, separated by commas
 * (`#, php-format,js-format`). Every other `#` line is a comment, and that
 * includes obsolete entries (`#~ msgid …`): gettext does not compile them
 * into the `.mo` file and WordPress never loads them, so they are not
 * checked. The header entry (`msgid ""`) is not checked. A line that the
 * parser does not know fails the test, so that a format change cannot
 * make the test skip entries.
 *
 * Placeholders (readPlaceholders)
 * -------------------------------
 * The grammar is the common part of PHP `sprintf()` and the `sprintf()` of
 * `@wordpress/i18n`:
 *
 *     %  [N$]  [flags - + 0 or 'c]  [width]  [.precision]  conversion
 *
 * with the conversions b c d e E f F g G o s u x X. `%%` is a literal and
 * reads no argument. Each placeholder becomes the argument it reads:
 * `%N$…` reads N, and unnumbered placeholders read 1, 2, 3 in order. The
 * two sprintf() functions count differently: in PHP a numbered placeholder
 * does not move that count, and in wp.i18n.sprintf() (@tannin/sprintf) it
 * does, so `%2$s / %s` reads 2 and 1 in PHP but 2 and 2 in JavaScript.
 * checkEntry() reads each translation under both rules. The argument is written
 * `%N$c` (number and conversion; flags, width and precision are not
 * compared), so `%s` and `%1$s` are the same and `%s` against `%d` is a
 * mismatch. A space flag (`% d`) is valid in both sprintf() functions, but
 * no string here uses one on purpose, and it is how "50 % de plus" breaks:
 * so the test treats it as a stray `%`, not as a placeholder. `%0$s` is
 * invalid in PHP 8 and is a stray `%` too.
 *
 * Rules (checkEntry)
 * ------------------
 * - Singular entry: the translation reads the same set of arguments as the
 *   msgid, under the PHP rule and under the JavaScript rule. The order can
 *   change, and an argument can be read more than once.
 * - Plural entry: no form reads an argument that msgid_plural does not
 *   read. A form can leave out an argument, as in « Un élément ».
 * - Entry with a `php-format` or `js-format` flag: every `%` in the msgid,
 *   the msgid_plural and each translation is part of a placeholder or of
 *   `%%`. In an entry with no format flag, the string does not go through
 *   sprintf(), so a literal `%` (« 500 % de zoom ») is correct and only the
 *   valid placeholders are compared. A literal that looks like a
 *   placeholder (`100%d` with no space) is read as one there; no string in
 *   the catalogs has one today.
 * - An empty translation (or an empty plural form) is skipped: WordPress
 *   shows the source string.
 * - A `fuzzy` entry is skipped: msgfmt leaves it out of the .mo file by
 *   default, so it is a draft that WordPress never shows.
 *
 * Each failure names the file, the line, the msgid (and msgctxt), the
 * field, and the placeholders that were expected and found.
 */

const fs = require( 'fs' );
const path = require( 'path' );

const PLUGIN_ROOT = path.resolve( __dirname, '..' );

const CATALOG_FOLDERS = [
	'languages',
	'glyphs-panel/languages',
	'variable-fonts/languages',
	'paragraph-styles/languages',
];

const FORMAT_FLAGS = [ 'php-format', 'js-format' ];

// `'c` is PHP's custom padding character (sprintf-js has no such flag; a
// js-format string never uses it). `[^$]` keeps `%'$s`-like text from
// reading `$` as the padding character of a numbered placeholder.
const PLACEHOLDER = /%(?:(\d+)\$)?[-+0]*(?:'[^$][-+0]*)?\d*(?:\.\d+)?([bcdeEfFgGosuxX])/y;

const ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '"': '"', '\\': '\\' };

/**
 * Decode the escapes of a PO string body (the text between the quotes).
 * Like gettext's read-po-lex.c: a one-letter escape, an octal escape of one
 * to three digits (`\045` is `%`), or a hexadecimal escape (`\x25`).
 *
 * @param {string} body Escaped text.
 * @return {string} Decoded text.
 */
function unescapePo( body ) {
	return body.replace( /\\(?:([0-7]{1,3})|x([0-9a-fA-F]+)|(.))/g, ( match, octal, hex, char ) => {
		if ( octal !== undefined ) {
			return String.fromCharCode( parseInt( octal, 8 ) );
		}
		if ( hex !== undefined ) {
			return String.fromCharCode( parseInt( hex, 16 ) );
		}
		return Object.prototype.hasOwnProperty.call( ESCAPES, char ) ? ESCAPES[ char ] : char;
	} );
}

/**
 * Parse the text of a .po file into its entries.
 *
 * @param {string} text File content (LF or CRLF).
 * @return {Array<Object>} Entries: { line, flags, msgctxt, msgid,
 *                          msgidPlural, msgstr }, where msgstr is an array
 *                          indexed by plural form (index 0 for a singular
 *                          entry). The header entry is included.
 * @throws {Error} On a line the parser does not know, or a continuation
 *                 line with no keyword before it.
 */
function parsePo( text ) {
	const lines = text.replace( /\r/g, '' ).split( '\n' );
	const entries = [];
	let entry = null;
	let field = null;

	const finish = () => {
		if ( entry && entry.msgid !== null ) {
			entries.push( entry );
		}
		entry = null;
		field = null;
	};
	const start = ( lineNumber ) => {
		entry = {
			line: lineNumber,
			flags: [],
			msgctxt: null,
			msgid: null,
			msgidPlural: null,
			msgstr: [],
		};
	};

	lines.forEach( ( raw, index ) => {
		const lineNumber = index + 1;
		const line = raw.trim();

		if ( line === '' ) {
			finish();
			return;
		}
		if ( line.startsWith( '#' ) ) {
			// A comment after a string starts the next entry.
			if ( entry && entry.msgid !== null ) {
				finish();
			}
			if ( ! entry ) {
				start( lineNumber );
			}
			field = null;
			if ( line.startsWith( '#,' ) ) {
				line
					.slice( 2 )
					.split( ',' )
					.map( ( flag ) => flag.trim() )
					.filter( Boolean )
					.forEach( ( flag ) => entry.flags.push( flag ) );
			}
			return;
		}

		const keyword = line.match( /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+"(.*)"$/ );
		if ( keyword ) {
			const [ , name, formIndex, body ] = keyword;
			// msgctxt or msgid after a msgid starts the next entry.
			if ( ( name === 'msgctxt' || name === 'msgid' ) && entry && entry.msgid !== null ) {
				finish();
			}
			if ( ! entry ) {
				start( lineNumber );
			}
			const value = unescapePo( body );
			if ( name === 'msgctxt' ) {
				entry.msgctxt = value;
				field = { key: 'msgctxt' };
			} else if ( name === 'msgid' ) {
				entry.msgid = value;
				entry.line = lineNumber;
				field = { key: 'msgid' };
			} else if ( name === 'msgid_plural' ) {
				entry.msgidPlural = value;
				field = { key: 'msgidPlural' };
			} else {
				const form = formIndex === undefined ? 0 : Number( formIndex );
				entry.msgstr[ form ] = value;
				field = { key: 'msgstr', form };
			}
			return;
		}

		const continuation = line.match( /^"(.*)"$/ );
		if ( continuation ) {
			if ( ! entry || ! field ) {
				throw new Error( `Line ${ lineNumber }: a continuation line with no keyword before it` );
			}
			const value = unescapePo( continuation[ 1 ] );
			if ( field.key === 'msgstr' ) {
				entry.msgstr[ field.form ] += value;
			} else {
				entry[ field.key ] += value;
			}
			return;
		}

		throw new Error( `Line ${ lineNumber }: unknown line: ${ line }` );
	} );
	finish();

	return entries;
}

/**
 * Read the placeholders of a string.
 *
 * The rule decides which argument a placeholder with no number reads. PHP's
 * sprintf() counts only the placeholders with no number. wp.i18n.sprintf()
 * (@tannin/sprintf) moves its counter after every placeholder, also a
 * numbered one, so `%2$s / %s` reads argument 2 twice there.
 *
 * @param {string} text Decoded string.
 * @param {string} rule 'php' (default) or 'js'.
 * @return {{args: string[], strays: string[]}} args: the arguments read,
 *         as `%N$c`, sorted and without duplicates. strays: each `%` that
 *         is not part of a placeholder or `%%`, shown with the text that
 *         follows it.
 */
function readPlaceholders( text, rule = 'php' ) {
	const args = new Set();
	const strays = [];
	let next = 1;

	for ( let i = 0; i < text.length; i++ ) {
		if ( text[ i ] !== '%' ) {
			continue;
		}
		if ( text[ i + 1 ] === '%' ) {
			i++;
			continue;
		}
		PLACEHOLDER.lastIndex = i;
		const match = PLACEHOLDER.exec( text );
		if ( ! match || /^0+$/.test( match[ 1 ] || '' ) ) {
			strays.push( JSON.stringify( text.slice( i, i + 6 ) ) );
			continue;
		}
		let number;
		if ( match[ 1 ] !== undefined ) {
			number = Number( match[ 1 ] );
			if ( rule === 'js' ) {
				next++;
			}
		} else {
			number = next++;
		}
		args.add( `%${ number }$${ match[ 2 ] }` );
		i += match[ 0 ].length - 1;
	}

	const sorted = Array.from( args ).sort( ( a, b ) => {
		const diff = parseInt( a.slice( 1 ), 10 ) - parseInt( b.slice( 1 ), 10 );
		return diff !== 0 ? diff : a.localeCompare( b );
	} );
	return { args: sorted, strays };
}

/**
 * Show a list of arguments in a failure message.
 *
 * @param {string[]} args Arguments as `%N$c`.
 * @return {string} The list, or "(none)".
 */
function showArgs( args ) {
	return args.length ? args.join( ', ' ) : '(none)';
}

/**
 * Check the placeholders of one entry.
 *
 * @param {Object} entry An entry from parsePo().
 * @return {string[]} One message per problem (without the file name);
 *                    empty when the entry is correct or not checked.
 */
function checkEntry( entry ) {
	const problems = [];
	if ( entry.msgid === '' ) {
		return problems; // The header entry.
	}
	if ( entry.flags.includes( 'fuzzy' ) ) {
		// A fuzzy translation is a draft: msgfmt leaves it out of the .mo
		// file by default, so WordPress never shows it.
		return problems;
	}

	const name =
		`line ${ entry.line } msgid ${ JSON.stringify( entry.msgid ) }` +
		( entry.msgctxt !== null ? ` (msgctxt ${ JSON.stringify( entry.msgctxt ) })` : '' );
	const isFormat = entry.flags.some( ( flag ) => FORMAT_FLAGS.includes( flag ) );
	const isPlural = entry.msgidPlural !== null;

	const strings = [ [ 'msgid', entry.msgid ] ];
	if ( isPlural ) {
		strings.push( [ 'msgid_plural', entry.msgidPlural ] );
	}
	entry.msgstr.forEach( ( text, form ) => {
		if ( text ) {
			strings.push( [ isPlural ? `msgstr[${ form }]` : 'msgstr', text ] );
		}
	} );

	if ( isFormat ) {
		strings.forEach( ( [ field, text ] ) => {
			const { args, strays } = readPlaceholders( text );
			strays.forEach( ( stray ) => {
				problems.push(
					`${ name } ${ field }: expected only placeholders (${ showArgs( args ) }) and %%; found a stray % at ${ stray }`
				);
			} );
		} );
	}

	// The same string can go through PHP's sprintf() and wp.i18n.sprintf(),
	// so a translation must read the right arguments under both rules. The
	// JavaScript rule is checked only when the PHP rule passes, so one
	// mistake gives one message.
	const sourceText = isPlural ? entry.msgidPlural : entry.msgid;
	entry.msgstr.forEach( ( text, form ) => {
		if ( ! text ) {
			return; // An empty translation: WordPress shows the source.
		}
		for ( const rule of [ 'php', 'js' ] ) {
			const source = readPlaceholders( sourceText, rule ).args;
			const found = readPlaceholders( text, rule ).args;
			const where = rule === 'js' ? ' (as wp.i18n.sprintf() reads it)' : '';
			let problem = null;
			if ( isPlural ) {
				if ( found.some( ( arg ) => ! source.includes( arg ) ) ) {
					problem = `${ name } msgstr[${ form }]${ where }: expected only arguments of msgid_plural (${ showArgs( source ) }); found ${ showArgs( found ) }`;
				}
			} else if ( found.join( ',' ) !== source.join( ',' ) ) {
				problem = `${ name } msgstr${ where }: expected ${ showArgs( source ) }; found ${ showArgs( found ) }`;
			}
			if ( problem ) {
				problems.push( problem );
				break;
			}
		}
	} );

	return problems;
}

/**
 * List the .po files of the catalogs.
 *
 * @return {string[]} Paths relative to the plugin root, with forward slashes.
 */
function findCatalogFiles() {
	return CATALOG_FOLDERS.flatMap( ( folder ) => {
		const dir = path.join( PLUGIN_ROOT, folder );
		if ( ! fs.existsSync( dir ) ) {
			return [];
		}
		return fs
			.readdirSync( dir )
			.filter( ( file ) => file.endsWith( '.po' ) )
			.sort()
			.map( ( file ) => `${ folder }/${ file }` );
	} );
}

/**
 * Build a .po text from lines, with CRLF line ends like the real files.
 *
 * @param {string[]} lines Lines.
 * @return {string} Text.
 */
function po( lines ) {
	return lines.join( '\r\n' ) + '\r\n';
}

/**
 * Parse one entry and return its problems.
 *
 * @param {string[]} lines Lines of one entry.
 * @return {string[]} Problems.
 */
function problemsOf( lines ) {
	const entries = parsePo( po( lines ) );
	expect( entries ).toHaveLength( 1 );
	return checkEntry( entries[ 0 ] );
}

describe( 'parsePo', () => {
	test( 'reads CRLF files, flags, msgctxt, continuations and escapes, and skips obsolete entries', () => {
		const entries = parsePo(
			po( [
				'msgid ""',
				'msgstr ""',
				'"Language: fr_FR\\n"',
				'',
				'#. translators: %s: font name',
				'#: file.php:1',
				'#, php-format,js-format',
				'msgctxt "button"',
				'msgid ""',
				'"Remove \\"%s\\" "',
				'"now"',
				'msgstr "Supprimer « %s » maintenant\\\\"',
				'',
				'#, php-format',
				'#~ msgid "Old %s"',
				'#~ msgstr "Ancien"',
				'',
				'msgid "%d item"',
				'msgid_plural "%d items"',
				'msgstr[0] "%d élément"',
				'msgstr[1] ""',
				'"%d éléments"',
			] )
		);

		expect( entries ).toHaveLength( 3 );
		expect( entries[ 0 ].msgid ).toBe( '' );
		expect( entries[ 0 ].msgstr[ 0 ] ).toBe( 'Language: fr_FR\n' );
		expect( entries[ 1 ] ).toEqual( {
			line: 9,
			flags: [ 'php-format', 'js-format' ],
			msgctxt: 'button',
			msgid: 'Remove "%s" now',
			msgidPlural: null,
			msgstr: [ 'Supprimer « %s » maintenant\\' ],
		} );
		expect( entries[ 2 ].flags ).toEqual( [] );
		expect( entries[ 2 ].msgidPlural ).toBe( '%d items' );
		expect( entries[ 2 ].msgstr ).toEqual( [ '%d élément', '%d éléments' ] );
	} );

	test( 'fails on a line it does not know', () => {
		expect( () => parsePo( po( [ 'msgid "A"', 'msgstr "B"', 'bogus' ] ) ) ).toThrow( 'Line 3: unknown line' );
	} );
} );

describe( 'readPlaceholders', () => {
	test.each( [
		[ 'Font %s', [ '%1$s' ] ],
		[ '%s and %s', [ '%1$s', '%2$s' ] ],
		[ '%2$s before %1$s', [ '%1$s', '%2$s' ] ],
		[ '%1$s, %1$s again', [ '%1$s' ] ],
		[ '%d of %d', [ '%1$d', '%2$d' ] ],
		[ '%.2f px and %05d', [ '%1$f', '%2$d' ] ],
		[ "%'*10s and %-5s", [ '%1$s', '%2$s' ] ],
		[ '%2$spx then %s', [ '%1$s', '%2$s' ] ],
		[ 'zoom to 500%%', [] ],
		[ 'no placeholder', [] ],
	] )( '%j reads %j', ( text, args ) => {
		expect( readPlaceholders( text ) ).toEqual( { args, strays: [] } );
	} );

	test.each( [
		[ '50 % de plus' ],
		[ '50 %' ],
		[ 'ends with %' ],
		[ '%0$s' ],
		[ '%z' ],
	] )( '%j has a stray %', ( text ) => {
		expect( readPlaceholders( text ).strays ).toHaveLength( 1 );
	} );
} );

describe( 'checkEntry', () => {
	test( 'passes a translation that reorders numbered placeholders', () => {
		expect(
			problemsOf( [
				'#, php-format',
				'msgid "%1$s in %2$s"',
				'msgstr "dans %2$s : %1$s"',
			] )
		).toEqual( [] );
	} );

	test( 'passes a translation that numbers unnumbered placeholders', () => {
		expect( problemsOf( [ '#, js-format', 'msgid "%s of %s"', 'msgstr "%2$s sur %1$s"' ] ) ).toEqual( [] );
	} );

	test( 'fails a dropped %s and names the line, msgid, msgctxt, expected and found', () => {
		expect(
			problemsOf( [ '#, php-format', 'msgctxt "ctx"', 'msgid "Font %s removed"', 'msgstr "Police supprimée"' ] )
		).toEqual( [ 'line 3 msgid "Font %s removed" (msgctxt "ctx") msgstr: expected %1$s; found (none)' ] );
	} );

	test( 'fails an added %s', () => {
		expect( problemsOf( [ '#, php-format', 'msgid "Font removed"', 'msgstr "Police %s supprimée"' ] ) ).toEqual( [
			'line 2 msgid "Font removed" msgstr: expected (none); found %1$s',
		] );
	} );

	test( 'fails a changed conversion', () => {
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr "Police %d"' ] ) ).toEqual( [
			'line 2 msgid "Font %s" msgstr: expected %1$s; found %1$d',
		] );
	} );

	test( 'fails a dropped placeholder in an entry with no format flag', () => {
		expect( problemsOf( [ 'msgid "Font %s"', 'msgstr "Police"' ] ) ).toHaveLength( 1 );
	} );

	test( 'fails a stray % in a format entry', () => {
		expect(
			problemsOf( [ '#, php-format', 'msgid "%d%% bigger"', 'msgstr "%d % de plus"' ] )
		).toEqual( [
			'line 2 msgid "%d%% bigger" msgstr: expected only placeholders (%1$d) and %%; found a stray % at "% de p"',
		] );
	} );

	test( 'passes a literal % in an entry with no format flag', () => {
		expect(
			problemsOf( [ 'msgid "Zoom to 500% now."', 'msgstr "Zoom à 500 % de zoom."' ] )
		).toEqual( [] );
	} );

	test( 'passes a plural form that leaves out the number', () => {
		expect(
			problemsOf( [
				'#, php-format',
				'msgid "One item in %2$s"',
				'msgid_plural "%1$d items in %2$s"',
				'msgstr[0] "Un élément dans %2$s"',
				'msgstr[1] "%1$d éléments dans %2$s"',
			] )
		).toEqual( [] );
	} );

	test( 'fails a plural form that reads an argument msgid_plural does not read', () => {
		expect(
			problemsOf( [
				'#, php-format',
				'msgid "%d item"',
				'msgid_plural "%d items"',
				'msgstr[0] "%d élément"',
				'msgstr[1] "%d éléments dans %s"',
			] )
		).toEqual( [
			'line 2 msgid "%d item" msgstr[1]: expected only arguments of msgid_plural (%1$d); found %1$d, %2$s',
		] );
	} );

	test( 'skips an empty translation and an empty plural form', () => {
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr ""' ] ) ).toEqual( [] );
		expect(
			problemsOf( [
				'#, php-format',
				'msgid "%d item"',
				'msgid_plural "%d items"',
				'msgstr[0] ""',
				'msgstr[1] ""',
			] )
		).toEqual( [] );
	} );

	test( 'skips a fuzzy entry, which WordPress never shows', () => {
		expect( problemsOf( [ '#, fuzzy, php-format', 'msgid "Font %s"', 'msgstr "Police"' ] ) ).toEqual( [] );
		// Control: the same entry without the fuzzy flag fails.
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr "Police"' ] ) ).toHaveLength( 1 );
	} );

	test( 'decodes octal and hexadecimal escapes before it compares', () => {
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr "Police \\045s"' ] ) ).toEqual( [] );
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr "Police \\x25s"' ] ) ).toEqual( [] );
		// Control: an escaped backslash stays a backslash, so the
		// placeholder is gone.
		expect( problemsOf( [ '#, php-format', 'msgid "Font %s"', 'msgstr "Police \\\\045s"' ] ) ).toHaveLength( 1 );
	} );

	test( 'fails an unnumbered placeholder that reads another argument in wp.i18n.sprintf()', () => {
		// PHP reads 2 and 1; wp.i18n.sprintf() reads 2 and 2, and A is lost.
		const problems = problemsOf( [ '#, js-format', 'msgid "%s / %s"', 'msgstr "%2$s / %s"' ] );
		expect( problems ).toHaveLength( 1 );
		expect( problems[ 0 ] ).toContain( 'as wp.i18n.sprintf() reads it' );
		expect( problems[ 0 ] ).toContain( 'expected %1$s, %2$s; found %2$s' );
		// Controls: numbered placeholders only, in any order, pass.
		expect( problemsOf( [ '#, js-format', 'msgid "%s / %s"', 'msgstr "%2$s / %1$s"' ] ) ).toEqual( [] );
		expect( problemsOf( [ '#, js-format', 'msgid "%s / %s"', 'msgstr "%1$s / %s"' ] ) ).toHaveLength( 1 );
	} );
} );

describe( 'translation catalogs', () => {
	const files = findCatalogFiles();

	test( 'each catalog folder has .po files', () => {
		const empty = CATALOG_FOLDERS.filter(
			( folder ) => ! files.some( ( file ) => file.startsWith( `${ folder }/` ) )
		);
		expect( empty ).toEqual( [] );
	} );

	test.each( files )( '%s: translations use the placeholders of their source', ( file ) => {
		const text = fs.readFileSync( path.join( PLUGIN_ROOT, file ), 'utf8' );
		const entries = parsePo( text );

		// Every msgid line is an entry, so the parser skipped nothing.
		const msgidLines = text.replace( /\r/g, '' ).match( /^msgid "/gm ) || [];
		expect( entries ).toHaveLength( msgidLines.length );
		expect( entries.length ).toBeGreaterThan( 1 );

		const problems = entries.flatMap( ( entry ) =>
			checkEntry( entry ).map( ( problem ) => `${ file } ${ problem }` )
		);
		expect( problems.join( '\n' ) ).toBe( '' );
	} );
} );
