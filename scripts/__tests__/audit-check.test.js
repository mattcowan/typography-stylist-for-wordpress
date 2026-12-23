/**
 * Tests for scripts/audit-check.js (#602).
 *
 * The fixtures are real `npm audit --json` reports of this repository,
 * trimmed to the entries the tests need: npm-audit-before-fix.json is from
 * before the body-parser and ws updates (four high advisories), and
 * npm-audit-after-fix.json from after them (the two allowed ones). No test
 * runs the real npm or uses the network: the command line tests pass
 * --input, or put a stand-in npm first on the PATH.
 */
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const { spawnSync } = require( 'child_process' );

const { checkAudit, validateAllowList, advisoryId } = require( '../audit-check' );

const SCRIPT = path.join( __dirname, '..', 'audit-check.js' );
const FIXTURES = path.join( __dirname, 'fixtures' );
const REAL_ALLOWLIST = path.join( __dirname, '..', 'audit-allowlist.json' );
const TODAY = '2026-12-22';

const PARSE5 = 'GHSA-wp8c-jm64-5g84';
const PLIST = 'GHSA-rwwr-mcmf-whxp';
const DOMUTILS_SUBSETS = 'GHSA-42h4-gpjh-8xhf';
const DOMUTILS_FEED = 'GHSA-67qx-9g9r-35qr';
const BODY_PARSER = 'GHSA-27r3-jxmh-p828';
const WS = 'GHSA-37g9-w4hg-h9qr';

/**
 * A fresh copy of a fixture report.
 *
 * @param {string} name File name in fixtures/
 * @return {Object} The parsed report
 */
function fixture( name ) {
	return JSON.parse( fs.readFileSync( path.join( FIXTURES, name ), 'utf8' ) );
}

/**
 * An allow list entry.
 *
 * @param {string} id        GHSA ID
 * @param {string} pkg       Package name
 * @param {Object} overrides Fields to replace
 * @return {Object} The entry
 */
function entry( id, pkg, overrides = {} ) {
	return { id, package: pkg, reason: 'Test tool only.', recheck: '2027-03-22', ...overrides };
}

const ALLOW_BOTH = { advisories: [ entry( PARSE5, 'parse5' ), entry( PLIST, 'plist' ) ] };

/**
 * A high advisory object as npm writes it in `via`.
 *
 * @param {string} id       GHSA ID
 * @param {string} pkg      Package name
 * @param {string} severity Severity
 * @return {Object} The advisory
 */
function advisory( id, pkg, severity = 'high' ) {
	return {
		source: 9999999,
		name: pkg,
		dependency: pkg,
		title: `Planted advisory on ${ pkg }`,
		url: `https://github.com/advisories/${ id }`,
		severity,
		range: '<99.0.0',
	};
}

const tempDirs = [];

/**
 * Writes files to a new temporary folder.
 *
 * @param {Object} files Contents (objects are written as JSON) by file name
 * @return {string} The folder
 */
function tempFiles( files ) {
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'typost-audit-' ) );
	tempDirs.push( dir );
	for ( const [ name, content ] of Object.entries( files ) ) {
		fs.writeFileSync(
			path.join( dir, name ),
			typeof content === 'string' ? content : JSON.stringify( content )
		);
	}
	return dir;
}

/**
 * Runs the script as a child process.
 *
 * @param {string[]} args Arguments
 * @param {Object}   env  Environment (default: this process's)
 * @return {Object} spawnSync result
 */
function run( args, env = process.env ) {
	return spawnSync( process.execPath, [ SCRIPT, ...args ], { encoding: 'utf8', env } );
}

/**
 * An environment whose `npm` is a Node script.
 *
 * @param {string} script The script's code
 * @return {Object} The environment
 */
function envWithNpm( script ) {
	const bin = tempFiles( {
		'fake-npm.js': script,
		npm: `#!/bin/sh\nexec "${ process.execPath }" "$(dirname "$0")/fake-npm.js" "$@"\n`,
		'npm.cmd': `@"${ process.execPath }" "%~dp0fake-npm.js" %*\r\n`,
	} );
	fs.chmodSync( path.join( bin, 'npm' ), 0o755 );
	// The variable is Path on Windows
	const key = Object.keys( process.env ).find( ( name ) => name.toUpperCase() === 'PATH' );
	return { ...process.env, [ key ]: bin + path.delimiter + process.env[ key ] };
}

afterAll( () => {
	tempDirs.forEach( ( dir ) => fs.rmSync( dir, { recursive: true, force: true } ) );
} );

describe( 'checkAudit() with the real reports', () => {
	test( 'fails on the high advisories that are not on the list, and names each one', () => {
		const result = checkAudit( fixture( 'npm-audit-before-fix.json' ), ALLOW_BOTH, TODAY );
		expect( result.failures ).toHaveLength( 2 );
		expect( result.failures[ 0 ] ).toContain( BODY_PARSER );
		expect( result.failures[ 0 ] ).toContain( 'body-parser' );
		expect( result.failures[ 1 ] ).toContain( WS );
		expect( result.failures[ 1 ] ).toContain( 'ws' );
		expect( result.allowed.join( '\n' ) ).toContain( PARSE5 );
		expect( result.allowed.join( '\n' ) ).toContain( PLIST );
	} );

	test( 'passes when the list has every high advisory', () => {
		const result = checkAudit( fixture( 'npm-audit-after-fix.json' ), ALLOW_BOTH, TODAY );
		expect( result.failures ).toEqual( [] );
		expect( result.allowed ).toHaveLength( 2 );
		expect( result.counts ).toMatchObject( { high: 2, moderate: 1, critical: 0 } );
	} );

	test( 'the same report fails when the list leaves out one of them', () => {
		const allow = { advisories: [ entry( PARSE5, 'parse5' ) ] };
		const result = checkAudit( fixture( 'npm-audit-after-fix.json' ), allow, TODAY );
		expect( result.failures ).toHaveLength( 1 );
		expect( result.failures[ 0 ] ).toContain( PLIST );
		expect( result.failures[ 0 ] ).toContain( 'plist' );
	} );

	test( 'passes with an empty list when the report has no high advisory', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities = { 'smol-toml': report.vulnerabilities[ 'smol-toml' ] };
		const result = checkAudit( report, { advisories: [] }, TODAY );
		expect( result.failures ).toEqual( [] );
		expect( result.counts.moderate ).toBe( 1 );
	} );

	test( 'a moderate advisory never fails', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures.join( '\n' ) ).not.toContain( 'GHSA-r4xh-jqrq-34v2' );
	} );
} );

describe( 'only advisory IDs count, not package names', () => {
	test( 'a second advisory on an allowed package fails', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities.parse5.via.push( advisory( 'GHSA-2222-3333-4444', 'parse5' ) );
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures ).toHaveLength( 1 );
		expect( result.failures[ 0 ] ).toContain( 'GHSA-2222-3333-4444' );
	} );

	test( 'a path that reaches an allowed and a non-allowed advisory fails on the second', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		// jest-environment-jsdom reaches parse5 (allowed) through jsdom; it
		// now also reaches a new package with an advisory that is not.
		report.vulnerabilities[ 'jest-environment-jsdom' ].via.push( 'planted-dep' );
		report.vulnerabilities[ 'planted-dep' ] = {
			name: 'planted-dep',
			severity: 'critical',
			isDirect: false,
			via: [ advisory( 'GHSA-5555-6666-7777', 'planted-dep', 'critical' ) ],
			effects: [ 'jest-environment-jsdom' ],
			range: '*',
			nodes: [ 'node_modules/planted-dep' ],
			fixAvailable: false,
		};
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures ).toHaveLength( 1 );
		expect( result.failures[ 0 ] ).toContain( 'GHSA-5555-6666-7777' );
		expect( result.failures[ 0 ] ).toContain( 'critical' );
	} );

	test( 'an entry for the right package but another ID does not allow the advisory', () => {
		const allow = { advisories: [ entry( 'GHSA-2222-3333-4444', 'parse5' ), entry( PLIST, 'plist' ) ] };
		const result = checkAudit( fixture( 'npm-audit-after-fix.json' ), allow, TODAY );
		expect( result.failures.join( '\n' ) ).toContain( PARSE5 );
	} );
} );

describe( 'fails closed', () => {
	test( 'an error object in the report', () => {
		const report = { error: { code: 'ENOLOCK', summary: 'This command requires an existing lockfile.' } };
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures ).toEqual( [
			'npm audit reported an error: ENOLOCK: This command requires an existing lockfile.',
		] );
	} );

	test.each( [
		[ 'null', null ],
		[ 'an array', [] ],
		[ 'another report version', { auditReportVersion: 1, advisories: {} } ],
		[ 'no vulnerabilities object', { auditReportVersion: 2 } ],
	] )( 'a report that is %s', ( label, report ) => {
		expect( checkAudit( report, ALLOW_BOTH, TODAY ).failures ).toHaveLength( 1 );
	} );

	test( 'a high advisory with no GHSA ID in its URL', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities.plist.via[ 0 ].url = 'https://example.com/advisory/1';
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures.join( '\n' ) ).toContain( 'has no GHSA ID' );
	} );

	test( 'an advisory with a severity the check does not know, even when it is allowed', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities.plist.via[ 0 ].severity = 'severe';
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		expect( result.failures.join( '\n' ) ).toContain( 'unknown severity' );
	} );

	test( 'a high package with no high advisory behind it', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities.plist.via[ 0 ].severity = 'moderate';
		const result = checkAudit( report, ALLOW_BOTH, TODAY );
		const text = result.failures.join( '\n' );
		expect( text ).toContain( 'plist is reported as high, but no high or critical advisory was found behind it' );
		expect( text ).toContain( '@guidepup/guidepup is reported as high' );
	} );

	test( 'a recheck date that is reached fails and names the entry', () => {
		const allow = { advisories: [ entry( PARSE5, 'parse5', { recheck: TODAY } ), entry( PLIST, 'plist' ) ] };
		const result = checkAudit( fixture( 'npm-audit-after-fix.json' ), allow, TODAY );
		expect( result.failures ).toHaveLength( 1 );
		expect( result.failures[ 0 ] ).toContain( `${ PARSE5 } (parse5): the recheck date ${ TODAY } is reached` );
	} );

	test( 'a recheck date one day later passes', () => {
		const allow = { advisories: [ entry( PARSE5, 'parse5', { recheck: '2026-12-23' } ), entry( PLIST, 'plist' ) ] };
		expect( checkAudit( fixture( 'npm-audit-after-fix.json' ), allow, TODAY ).failures ).toEqual( [] );
	} );
} );

describe( 'validateAllowList()', () => {
	test.each( [
		[ 'not an object', null, 'must be an object' ],
		[ 'no advisories array', { advisories: {} }, 'must be an object' ],
		[ 'an entry that is not an object', { advisories: [ 'GHSA-wp8c-jm64-5g84' ] }, 'is not an object' ],
		[ 'a bad ID', { advisories: [ entry( 'CVE-2026-1', 'parse5' ) ] }, '"id" must be a GHSA ID' ],
		[ 'no package', { advisories: [ entry( PARSE5, '' ) ] }, '"package" must name' ],
		[ 'no reason', { advisories: [ entry( PARSE5, 'parse5', { reason: ' ' } ) ] }, '"reason" must say' ],
		[ 'no recheck date', { advisories: [ entry( PARSE5, 'parse5', { recheck: undefined } ) ] }, '"recheck" must be a date' ],
		[ 'a date that does not exist', { advisories: [ entry( PARSE5, 'parse5', { recheck: '2027-02-30' } ) ] }, '"recheck" must be a date' ],
		[ 'a duplicate ID', { advisories: [ entry( PARSE5, 'parse5' ), entry( PARSE5, 'parse5' ) ] }, 'more than once' ],
	] )( 'fails on %s', ( label, data, message ) => {
		const { failures } = validateAllowList( data, TODAY );
		expect( failures ).toHaveLength( 1 );
		expect( failures[ 0 ] ).toContain( message );
	} );

	test( 'an invalid list fails the check even when the report has no high advisory', () => {
		const report = fixture( 'npm-audit-after-fix.json' );
		report.vulnerabilities = {};
		expect( checkAudit( report, { advisories: [ entry( 'bad', 'x' ) ] }, TODAY ).failures ).toHaveLength( 1 );
	} );

	test( 'an entry that the report no longer has is a note, not a failure', () => {
		const allow = { advisories: [ ...ALLOW_BOTH.advisories, entry( BODY_PARSER, 'body-parser' ) ] };
		const result = checkAudit( fixture( 'npm-audit-after-fix.json' ), allow, TODAY );
		expect( result.failures ).toEqual( [] );
		expect( result.notes ).toEqual( [
			`${ BODY_PARSER } (body-parser) is no longer reported: remove it from the allow list.`,
		] );
	} );

	test( 'the real allow list is valid and covers the real report', () => {
		const data = JSON.parse( fs.readFileSync( REAL_ALLOWLIST, 'utf8' ) );
		expect( validateAllowList( data, TODAY ).failures ).toEqual( [] );
		expect( data.advisories.map( ( a ) => a.id ).sort() ).toEqual( [ PARSE5, PLIST, DOMUTILS_SUBSETS, DOMUTILS_FEED ].sort() );
		expect( checkAudit( fixture( 'npm-audit-after-fix.json' ), data, TODAY ).failures ).toEqual( [] );
	} );
} );

test( 'advisoryId() reads the GHSA ID at the end of the URL only', () => {
	expect( advisoryId( { url: `https://github.com/advisories/${ PARSE5 }` } ) ).toBe( PARSE5 );
	expect( advisoryId( { url: `https://example.com/${ PARSE5 }/more` } ) ).toBeNull();
	expect( advisoryId( {} ) ).toBeNull();
} );

describe( 'command line', () => {
	test( 'exits 1 and names the advisory when one is not on the list', () => {
		const dir = tempFiles( { 'allow.json': ALLOW_BOTH } );
		const result = run( [
			'--input', path.join( FIXTURES, 'npm-audit-before-fix.json' ),
			'--allowlist', path.join( dir, 'allow.json' ),
			'--today', TODAY,
		] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( BODY_PARSER );
		expect( result.stderr ).toContain( WS );
	} );

	test( 'exits 0 when the list has every high advisory', () => {
		const dir = tempFiles( { 'allow.json': ALLOW_BOTH } );
		const result = run( [
			'--input', path.join( FIXTURES, 'npm-audit-after-fix.json' ),
			'--allowlist', path.join( dir, 'allow.json' ),
			'--today', TODAY,
		] );
		expect( result.stderr ).toBe( '' );
		expect( result.status ).toBe( 0 );
		expect( result.stdout ).toContain( `allowed: ${ PARSE5 }` );
	} );

	test.each( [
		[ 'empty output', '' ],
		[ 'output that is not JSON', 'npm ERR! network timeout' ],
		[ 'an error object', JSON.stringify( { error: { code: 'EAI_AGAIN', summary: 'request failed' } } ) ],
	] )( 'exits 1 on %s', ( label, text ) => {
		const dir = tempFiles( { 'audit.json': text, 'allow.json': ALLOW_BOTH } );
		const result = run( [
			'--input', path.join( dir, 'audit.json' ),
			'--allowlist', path.join( dir, 'allow.json' ),
			'--today', TODAY,
		] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toMatch( /✗ / );
	} );

	test( 'exits 1 when the allow list cannot be read', () => {
		const dir = tempFiles( { 'allow.json': '{ not json' } );
		const result = run( [
			'--input', path.join( FIXTURES, 'npm-audit-after-fix.json' ),
			'--allowlist', path.join( dir, 'allow.json' ),
			'--today', TODAY,
		] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( 'allow.json as JSON' );
	} );

	// Every --dir case below stops before npm audit, or reads a saved
	// report, so none needs the network.
	test( 'with --dir, uses the allow list of that folder', () => {
		const dir = tempFiles( { 'audit-allowlist.json': ALLOW_BOTH } );
		const result = run( [
			'--dir', dir,
			'--input', path.join( FIXTURES, 'npm-audit-after-fix.json' ),
			'--today', TODAY,
		] );
		expect( result.stderr ).toBe( '' );
		expect( result.status ).toBe( 0 );
	} );

	test( 'with --dir and no allow list there, allows nothing, not even what the main list allows', () => {
		const result = run( [
			'--dir', tempFiles( {} ),
			'--input', path.join( FIXTURES, 'npm-audit-after-fix.json' ),
			'--today', TODAY,
		] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( `${ PARSE5 } (parse5, high) is not on the allow list` );
	} );

	test( 'with --dir, a named allow list that is missing still fails', () => {
		const dir = tempFiles( {} );
		const result = run( [
			'--dir', dir,
			'--input', path.join( FIXTURES, 'npm-audit-after-fix.json' ),
			'--allowlist', path.join( dir, 'missing.json' ),
			'--today', TODAY,
		] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( 'missing.json' );
	} );

	test( 'exits 1 for a folder with no package-lock.json, instead of auditing a parent folder', () => {
		const result = run( [ '--dir', __dirname ] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( 'There is no package-lock.json in' );
	} );

	// With NODE_ENV=production or an omit setting, npm audit leaves out the
	// types that the command does not name, and reports no advisory for them.
	// The stand-in npm does the same for every type.
	test( 'asks npm for every dependency type, so an omit setting cannot empty the report', () => {
		const report = path.join( FIXTURES, 'npm-audit-before-fix.json' );
		const env = envWithNpm( `
			const args = process.argv.slice( 2 );
			const all = [ 'dev', 'optional', 'peer' ].every( ( type ) => args.includes( '--include=' + type ) );
			const json = args[ 0 ] === 'audit' && args.includes( '--json' );
			process.stdout.write( ! json ? 'not JSON' : all
				? require( 'fs' ).readFileSync( ${ JSON.stringify( report ) }, 'utf8' )
				: JSON.stringify( { auditReportVersion: 2, vulnerabilities: {} } ) );
			process.exitCode = 1;
		` );
		const result = run( [ '--dir', tempFiles( { 'package-lock.json': {} } ), '--today', TODAY ], env );
		expect( result.stderr ).toContain( BODY_PARSER );
		expect( result.stderr ).toContain( WS );
		expect( result.status ).toBe( 1 );
	} );

	test( 'exits 1 on an unknown argument', () => {
		const result = run( [ '--audit-level=high' ] );
		expect( result.status ).toBe( 1 );
		expect( result.stderr ).toContain( 'Unknown argument' );
	} );
} );
