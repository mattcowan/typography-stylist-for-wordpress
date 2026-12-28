/**
 * Readers for the translation catalog files: .po and .pot text, and .mo.
 * They need no gettext tools and no WP-CLI. scripts/i18n.js and the catalog
 * tests use them.
 *
 * The .po and .pot files (parsePo)
 * --------------------------------
 * The line ends can be LF or CRLF. A string can continue on `"…"` lines
 * after its keyword. Escapes are decoded as gettext does: one letter (`\"`,
 * `\\`, `\n`, `\t`, `\r`, `\a`, `\b`, `\f`, `\v`), octal (`\045` is `%`) and
 * hexadecimal (`\x25`). `#,` lines give the flags, separated by commas
 * (`#, php-format,js-format`), and `#:` lines the references, separated by
 * spaces (`#: assets/js/editor.js:12`). Every other `#` line is a comment,
 * and that includes obsolete entries (`#~ msgid …`): gettext does not
 * compile them into the `.mo` file and WordPress never loads them. The
 * header entry (`msgid ""`) is an entry. A line that the parser does not
 * know is an error, so that a format change cannot make a test skip entries.
 */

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
 * Parse the text of a .po or .pot file into its entries.
 *
 * @param {string} text File content (LF or CRLF).
 * @return {Array<Object>} Entries: { line, flags, references, msgctxt,
 *                          msgid, msgidPlural, msgstr }, where references
 *                          are file paths without the line number, and
 *                          msgstr is an array indexed by plural form (index
 *                          0 for a singular entry). The header entry is
 *                          included.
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
			references: [],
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
			} else if ( line.startsWith( '#:' ) ) {
				line
					.slice( 2 )
					.split( /\s+/ )
					.filter( Boolean )
					.forEach( ( reference ) => entry.references.push( reference.replace( /:\d*$/, '' ) ) );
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
 * The key of an entry in a .mo and in a .json file: the msgid, with the
 * msgctxt and U+0004 before it when the entry has one.
 *
 * @param {Object} entry An entry with msgctxt and msgid.
 * @return {string} The key.
 */
function entryKey( entry ) {
	return entry.msgctxt === null ? entry.msgid : `${ entry.msgctxt }\u0004${ entry.msgid }`;
}

/**
 * Read a .mo file.
 *
 * @param {Buffer} buffer File content.
 * @return {Map<string, string>} Each source string as the file holds it (a
 *         msgctxt ends with U+0004, a msgid_plural starts after U+0000)
 *         with its translation (plural forms separated by U+0000). The key
 *         '' has the headers.
 * @throws {Error} When the content is not a .mo file.
 */
function parseMo( buffer ) {
	const MAGIC = 0x950412de;
	if ( buffer.length < 28 || ( buffer.readUInt32LE( 0 ) !== MAGIC && buffer.readUInt32BE( 0 ) !== MAGIC ) ) {
		throw new Error( 'not a .mo file' );
	}
	const read = buffer.readUInt32LE( 0 ) === MAGIC ? ( at ) => buffer.readUInt32LE( at ) : ( at ) => buffer.readUInt32BE( at );
	const string = ( table, index ) => {
		const length = read( table + index * 8 );
		const offset = read( table + index * 8 + 4 );
		return buffer.toString( 'utf8', offset, offset + length );
	};
	const messages = new Map();
	for ( let i = 0; i < read( 8 ); i++ ) {
		messages.set( string( read( 12 ), i ), string( read( 16 ), i ) );
	}
	return messages;
}

module.exports = { parsePo, parseMo, entryKey };
