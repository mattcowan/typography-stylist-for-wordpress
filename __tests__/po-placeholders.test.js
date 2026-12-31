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
 * scripts/i18n-formats.js reads the files (parsePo()). The header entry
 * (`msgid ""`) and obsolete entries (`#~ msgid …`) are not checked.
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
 * - A `fuzzy` entry is checked like any other: `npm run i18n:mo` (WP-CLI)
 *   puts it in the .mo file, so WordPress shows it. Only msgfmt leaves it
 *   out.
 *
 * Each failure names the file, the line, the msgid (and msgctxt), the
 * field, and the placeholders that were expected and found.
 */

const fs = require( 'fs' );
const path = require( 'path' );
const { parsePo } = require( '../scripts/i18n-formats' );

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
			references: [ 'file.php' ],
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

	test( 'checks a fuzzy entry, which WP-CLI puts in the .mo file', () => {
		expect( problemsOf( [ '#, fuzzy, php-format', 'msgid "Font %s"', 'msgstr "Police"' ] ) ).toHaveLength( 1 );
		// Control: the same entry with its placeholder passes.
		expect( problemsOf( [ '#, fuzzy, php-format', 'msgid "Font %s"', 'msgstr "Police %s"' ] ) ).toEqual( [] );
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
