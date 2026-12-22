/**
 * npm audit gate for CI (#602). Zero dependencies.
 *
 * Fails on every high or critical advisory in the installed packages,
 * except the advisories that scripts/audit-allowlist.json names. Moderate,
 * low and info advisories are counted, never fail.
 *
 *   node scripts/audit-check.js
 *     Runs `npm audit --json` in the plugin root and checks its report.
 *
 *   node scripts/audit-check.js --input <report.json>
 *     Checks a saved report instead (the tests use this; no network).
 *
 *   node scripts/audit-check.js --dir <folder>
 *     Checks the package-lock.json of another folder, such as
 *     tests/e2e/wp-env (#399). Nothing has to be installed there. The allow
 *     list is the audit-allowlist.json in that folder. Without that file, no
 *     advisory is allowed.
 *
 *   --allowlist <file>  Another allow list (default scripts/audit-allowlist.json).
 *   --today YYYY-MM-DD  The date for the recheck dates (default: today, UTC).
 *
 * Only advisory IDs count, never package names. npm puts each advisory on
 * the package that has the vulnerable code (`vulnerabilities[name].via[]`,
 * an object with the advisory `url`), and a package that only depends on
 * it gets the package name as a string in `via`. So an allow list entry
 * for GHSA-x does not cover another advisory on the same package, or on a
 * package that the same dependency path also reaches.
 *
 * The check fails closed. Each of these fails it, with a message that
 * names the cause:
 *   - output that is not JSON, or JSON with an `error` object (npm audit
 *     could not reach the registry, ...);
 *   - a folder with no package-lock.json;
 *   - a report version other than 2, or no `vulnerabilities` object;
 *   - a high or critical advisory that is not on the list, or that has no
 *     GHSA ID in its URL (it cannot be matched), or a severity it does not
 *     know;
 *   - a package that npm reports as high or critical when no high or
 *     critical advisory can be found behind it through `via`;
 *   - an allow list that is not valid (see validateAllowList());
 *   - an allow list entry whose recheck date is today or earlier: read the
 *     advisory again, then move the date or remove the entry.
 * An allow list entry that the report no longer has does not fail the
 * check: the output says to remove it. A Dependabot pull request that
 * clears an advisory can then pass without an edit to the list.
 *
 * npm audit exits 1 whenever it finds an advisory, so its exit code is not
 * used: the JSON on its standard output is the only input.
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { spawnSync } = require( 'child_process' );

const ROOT = path.join( __dirname, '..' );
const ALLOWLIST_NAME = 'audit-allowlist.json';

// Every dependency type by name. With NODE_ENV=production or an omit
// setting, npm audit leaves types out, and reports 0 advisories for them:
// every package here is a dev dependency, so the check would pass on
// nothing. --include wins over both. The report does not show the
// difference (its metadata counts the packages that were left out too).
const AUDIT_ARGS = [ 'audit', '--json', '--include=dev', '--include=optional', '--include=peer' ];

const SEVERITIES = [ 'info', 'low', 'moderate', 'high', 'critical' ];
const FAILING = new Set( [ 'high', 'critical' ] );
const GHSA_ID = /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/;
const GHSA_IN_URL = /\/(GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\/?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Whether a string is a real calendar date in the form YYYY-MM-DD.
 *
 * @param {*} value The value to test
 * @return {boolean} True for a valid date
 */
function isDate( value ) {
	if ( typeof value !== 'string' ) {
		return false;
	}
	const m = value.match( DATE );
	if ( ! m ) {
		return false;
	}
	const d = new Date( Date.UTC( +m[ 1 ], +m[ 2 ] - 1, +m[ 3 ] ) );
	return d.toISOString().slice( 0, 10 ) === value;
}

/**
 * Whether a value is a string with text in it.
 *
 * @param {*} value The value to test
 * @return {boolean} True for a non-empty string
 */
function hasText( value ) {
	return typeof value === 'string' && value.trim() !== '';
}

/**
 * Checks the allow list.
 *
 * The file is an object with an `advisories` array. Each entry has `id`
 * (a GHSA ID), `package` (the package npm reports it on, for the reader),
 * `reason` (why the advisory does not affect the plugin, and what removes
 * it) and `recheck` (YYYY-MM-DD: from this date on, the check fails until
 * someone reads the advisory again).
 *
 * @param {*}      data  The parsed allow list
 * @param {string} today Today as YYYY-MM-DD
 * @return {{entries: Map<string, Object>, failures: string[]}} The valid
 *         entries by ID, and one message per problem
 */
function validateAllowList( data, today ) {
	const entries = new Map();
	const failures = [];
	if ( ! data || typeof data !== 'object' || ! Array.isArray( data.advisories ) ) {
		failures.push( 'The allow list must be an object with an "advisories" array.' );
		return { entries, failures };
	}
	data.advisories.forEach( ( entry, i ) => {
		const label = `Allow list entry ${ i + 1 }`;
		if ( ! entry || typeof entry !== 'object' ) {
			failures.push( `${ label } is not an object.` );
			return;
		}
		const problems = [];
		if ( typeof entry.id !== 'string' || ! GHSA_ID.test( entry.id ) ) {
			problems.push( '"id" must be a GHSA ID, such as GHSA-wp8c-jm64-5g84' );
		}
		if ( ! hasText( entry.package ) ) {
			problems.push( '"package" must name the package' );
		}
		if ( ! hasText( entry.reason ) ) {
			problems.push( '"reason" must say why the advisory is allowed' );
		}
		if ( ! isDate( entry.recheck ) ) {
			problems.push( '"recheck" must be a date in the form YYYY-MM-DD' );
		}
		const name = typeof entry.id === 'string' ? `${ label } (${ entry.id })` : label;
		if ( problems.length ) {
			failures.push( `${ name }: ${ problems.join( '; ' ) }.` );
			return;
		}
		if ( entries.has( entry.id ) ) {
			failures.push( `${ name } is in the allow list more than once.` );
			return;
		}
		if ( entry.recheck <= today ) {
			failures.push(
				`${ entry.id } (${ entry.package }): the recheck date ${ entry.recheck } is reached. ` +
				'Read the advisory again, then move the date or remove the entry.'
			);
		}
		entries.set( entry.id, entry );
	} );
	return { entries, failures };
}

/**
 * The advisory ID of one `via` object: the GHSA ID at the end of its URL.
 *
 * @param {Object} advisory A `via` object of the report
 * @return {string|null} The GHSA ID, or null when the URL has none
 */
function advisoryId( advisory ) {
	if ( typeof advisory.url !== 'string' ) {
		return null;
	}
	const m = advisory.url.match( GHSA_IN_URL );
	return m ? m[ 1 ] : null;
}

/**
 * Checks an `npm audit --json` report against the allow list.
 *
 * @param {*}      report    The parsed report
 * @param {*}      allowData The parsed allow list
 * @param {string} today     Today as YYYY-MM-DD
 * @return {{failures: string[], allowed: string[], notes: string[], counts: Object}}
 *         Messages for each failure, each allowed advisory and each note,
 *         and the number of distinct advisories per severity
 */
function checkAudit( report, allowData, today ) {
	const failures = [];
	const allowed = [];
	const notes = [];
	const counts = {};
	SEVERITIES.forEach( ( s ) => ( counts[ s ] = 0 ) );

	if ( ! report || typeof report !== 'object' || Array.isArray( report ) ) {
		failures.push( 'The npm audit output is not a JSON object.' );
		return { failures, allowed, notes, counts };
	}
	if ( report.error ) {
		const e = report.error;
		const text = [ e.code, e.summary, e.detail ].filter( hasText ).join( ': ' );
		failures.push( `npm audit reported an error: ${ text || JSON.stringify( e ) }` );
		return { failures, allowed, notes, counts };
	}
	if ( report.auditReportVersion !== 2 ) {
		failures.push(
			`Unknown npm audit report version ${ JSON.stringify( report.auditReportVersion ) } ` +
			'(this check reads version 2).'
		);
		return { failures, allowed, notes, counts };
	}
	const vulns = report.vulnerabilities;
	if ( ! vulns || typeof vulns !== 'object' || Array.isArray( vulns ) ) {
		failures.push( 'The npm audit report has no "vulnerabilities" object.' );
		return { failures, allowed, notes, counts };
	}

	const list = validateAllowList( allowData, today );
	failures.push( ...list.failures );

	// Every advisory object, once per ID (or per source number when the
	// URL has no GHSA ID), with the packages npm reports it on.
	const advisories = new Map();
	for ( const [ name, vuln ] of Object.entries( vulns ) ) {
		const via = vuln && Array.isArray( vuln.via ) ? vuln.via : null;
		if ( ! via ) {
			failures.push( `${ name }: the report has no "via" list for this package.` );
			continue;
		}
		for ( const item of via ) {
			if ( ! item || typeof item !== 'object' ) {
				continue;
			}
			const id = advisoryId( item );
			const key = id || `source ${ item.source }: ${ item.title }`;
			if ( ! advisories.has( key ) ) {
				advisories.set( key, {
					id,
					title: hasText( item.title ) ? item.title : '(no title)',
					severity: item.severity,
					url: item.url,
					packages: new Set(),
				} );
			}
			advisories.get( key ).packages.add( name );
		}
	}

	const reported = new Set();
	for ( const [ key, adv ] of advisories ) {
		const where = [ ...adv.packages ].join( ', ' );
		const known = SEVERITIES.includes( adv.severity );
		if ( known ) {
			counts[ adv.severity ]++;
		}
		if ( adv.id ) {
			reported.add( adv.id );
		}
		if ( known && ! FAILING.has( adv.severity ) ) {
			continue;
		}
		const severity = known ? adv.severity : `unknown severity ${ JSON.stringify( adv.severity ) }`;
		if ( ! adv.id ) {
			failures.push( `${ key } (${ where }, ${ severity }) has no GHSA ID, so the allow list cannot match it.` );
		} else if ( known && list.entries.has( adv.id ) ) {
			allowed.push( `${ adv.id } (${ where }, ${ severity }): ${ adv.title }` );
		} else {
			failures.push( `${ adv.id } (${ where }, ${ severity }) is not on the allow list: ${ adv.title } ${ adv.url || '' }`.trim() );
		}
	}

	// A package npm rates high or critical must lead, through "via", to at
	// least one high or critical advisory. If not, the report has a shape
	// this check does not read, and it must not pass.
	const reachesSevere = ( name, seen ) => {
		if ( seen.has( name ) ) {
			return false;
		}
		seen.add( name );
		const vuln = vulns[ name ];
		if ( ! vuln || ! Array.isArray( vuln.via ) ) {
			return false;
		}
		return vuln.via.some( ( item ) =>
			typeof item === 'string'
				? reachesSevere( item, seen )
				: !! item && typeof item === 'object' &&
					( FAILING.has( item.severity ) || ! SEVERITIES.includes( item.severity ) )
		);
	};
	for ( const [ name, vuln ] of Object.entries( vulns ) ) {
		const severity = vuln && vuln.severity;
		const severe = FAILING.has( severity ) || ! SEVERITIES.includes( severity );
		if ( severe && Array.isArray( vuln && vuln.via ) && ! reachesSevere( name, new Set() ) ) {
			failures.push( `${ name } is reported as ${ severity }, but no high or critical advisory was found behind it.` );
		}
	}

	for ( const [ id, entry ] of list.entries ) {
		if ( ! reported.has( id ) ) {
			notes.push( `${ id } (${ entry.package }) is no longer reported: remove it from the allow list.` );
		}
	}

	return { failures, allowed, notes, counts };
}

/**
 * Reads the command line options.
 *
 * @param {string[]} argv The arguments after the script name
 * @return {Object} The options
 */
function parseArgs( argv ) {
	const opts = { input: null, dir: null, allowlist: null, today: null };
	for ( let i = 0; i < argv.length; i++ ) {
		const arg = argv[ i ];
		const value = argv[ i + 1 ];
		if ( [ '--input', '--dir', '--allowlist', '--today' ].includes( arg ) ) {
			if ( value === undefined ) {
				throw new Error( `${ arg } needs a value.` );
			}
			opts[ arg.slice( 2 ) ] = value;
			i++;
		} else {
			throw new Error( `Unknown argument: ${ arg }` );
		}
	}
	if ( opts.today !== null && ! isDate( opts.today ) ) {
		throw new Error( '--today must be a date in the form YYYY-MM-DD.' );
	}
	return opts;
}

/**
 * Reads the allow list for this run: the file of --allowlist, or the one
 * that belongs to the folder.
 *
 * @param {Object} opts The options of parseArgs()
 * @return {*} The parsed allow list
 */
function readAllowList( opts ) {
	const file = opts.allowlist || path.join( opts.dir || __dirname, ALLOWLIST_NAME );
	// Only the default file of another folder is optional: without it,
	// nothing is allowed there.
	if ( opts.dir && ! opts.allowlist && ! fs.existsSync( file ) ) {
		return { advisories: [] };
	}
	return parseJson( fs.readFileSync( file, 'utf8' ), file );
}

/**
 * Runs `npm audit --json` in a folder, for every dependency type.
 *
 * @param {string} dir The folder with the package-lock.json to check
 * @return {string} Its standard output
 */
function runNpmAudit( dir ) {
	// In a folder that is not a package, npm goes up to the first parent
	// that is one, and would audit the plugin root under the wrong name.
	if ( ! fs.existsSync( path.join( dir, 'package-lock.json' ) ) ) {
		throw new Error( `There is no package-lock.json in ${ dir }.` );
	}
	const options = { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
	// npm is npm.cmd on Windows, which only a shell runs. The command is a
	// fixed string, so the shell gets no outside input.
	const result =
		process.platform === 'win32'
			? spawnSync( `npm ${ AUDIT_ARGS.join( ' ' ) }`, { ...options, shell: true } )
			: spawnSync( 'npm', AUDIT_ARGS, options );
	if ( result.error ) {
		throw new Error( `Could not run npm audit: ${ result.error.message }` );
	}
	return result.stdout || '';
}

/**
 * Reads and parses a JSON file or text, with a message that names it.
 *
 * @param {string} text  The JSON text
 * @param {string} label What it is, for the message
 * @return {*} The parsed value
 */
function parseJson( text, label ) {
	try {
		return JSON.parse( text );
	} catch ( e ) {
		throw new Error( `Could not read ${ label } as JSON: ${ e.message }` );
	}
}

/**
 * The command line entry point.
 *
 * @param {string[]} argv The arguments after the script name
 * @return {number} The exit code
 */
function main( argv ) {
	const out = ( line ) => process.stdout.write( `${ line }\n` );
	const err = ( line ) => process.stderr.write( `${ line }\n` );
	let result;
	try {
		const opts = parseArgs( argv );
		const today = opts.today || new Date().toISOString().slice( 0, 10 );
		const text = opts.input ? fs.readFileSync( opts.input, 'utf8' ) : runNpmAudit( opts.dir || ROOT );
		if ( text.trim() === '' ) {
			throw new Error( 'npm audit wrote no output.' );
		}
		const report = parseJson( text, opts.input || 'the npm audit output' );
		result = checkAudit( report, readAllowList( opts ), today );
	} catch ( e ) {
		err( `✗ ${ e.message }` );
		return 1;
	}
	const { failures, allowed, notes, counts } = result;
	out( `Advisories: ${ SEVERITIES.slice().reverse().map( ( s ) => `${ counts[ s ] } ${ s }` ).join( ', ' ) }.` );
	allowed.forEach( ( line ) => out( `  allowed: ${ line }` ) );
	notes.forEach( ( line ) => out( `  note: ${ line }` ) );
	if ( failures.length ) {
		failures.forEach( ( line ) => err( `✗ ${ line }` ) );
		err( `✗ npm audit check failed (${ failures.length } problem${ failures.length === 1 ? '' : 's' }).` );
		return 1;
	}
	out( '✓ No high or critical advisory outside the allow list.' );
	return 0;
}

if ( require.main === module ) {
	process.exitCode = main( process.argv.slice( 2 ) );
}

module.exports = { checkAudit, validateAllowList, advisoryId, isDate, parseArgs, main };
