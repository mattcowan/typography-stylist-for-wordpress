/**
 * The login of the e2e setups (tests/e2e/login.js, #588): a login that
 * WordPress sends to the admin email check counts as a login that worked,
 * and a failed login stops at once with the error from WordPress.
 */
const { isLoggedInUrl, logIn } = require( '../tests/e2e/login' );

const BASE = 'http://127.0.0.1:8080';
// The URL that wp-login.php builds when the check is due: add_query_arg()
// on wp_login_url( $redirect_to )
const CONFIRM = `${ BASE }/wp-login.php?redirect_to=http%3A%2F%2F127.0.0.1%3A8080%2Fwp-admin%2F&action=confirm_admin_email&wp_lang=en_US`;

describe( 'isLoggedInUrl()', () => {
	test( 'a page under /wp-admin/ of the site matches', () => {
		expect( isLoggedInUrl( `${ BASE }/wp-admin/`, BASE ) ).toBe( true );
		expect( isLoggedInUrl( `${ BASE }/wp-admin/post-new.php?x=1`, BASE ) ).toBe( true );
		expect( isLoggedInUrl( new URL( `${ BASE }/wp-admin/index.php` ), `${ BASE }/` ) ).toBe( true );
	} );

	test( 'the admin email check after the login matches', () => {
		expect( isLoggedInUrl( CONFIRM, BASE ) ).toBe( true );
		expect( isLoggedInUrl( `${ BASE }/wp-login.php?action=confirm_admin_email`, BASE ) ).toBe( true );
	} );

	test( 'the plain wp-login.php that a failed login shows does not match', () => {
		expect( isLoggedInUrl( `${ BASE }/wp-login.php`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-login.php?redirect_to=http%3A%2F%2F127.0.0.1%3A8080%2Fwp-admin%2F&reauth=1`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-login.php?action=lostpassword`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-login.php?loggedout=true`, BASE ) ).toBe( false );
	} );

	test( 'action=confirm_admin_email only inside redirect_to does not match', () => {
		const inner = encodeURIComponent( `${ BASE }/wp-login.php?action=confirm_admin_email` );
		expect( isLoggedInUrl( `${ BASE }/wp-login.php?redirect_to=${ inner }`, BASE ) ).toBe( false );
	} );

	test( 'another origin, a look-alike path or a bad URL does not match', () => {
		expect( isLoggedInUrl( 'http://127.0.0.1:9999/wp-admin/', BASE ) ).toBe( false );
		expect( isLoggedInUrl( 'https://127.0.0.1:8080/wp-admin/', BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-administrator/`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-admin`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/blog/wp-login.php?action=confirm_admin_email`, BASE ) ).toBe( false );
		expect( isLoggedInUrl( 'not a url', BASE ) ).toBe( false );
		expect( isLoggedInUrl( `${ BASE }/wp-admin/`, undefined ) ).toBe( false );
	} );

	test( 'a site in a subfolder matches only under its own path', () => {
		const sub = 'http://localhost/blog';
		expect( isLoggedInUrl( 'http://localhost/blog/wp-admin/', sub ) ).toBe( true );
		expect( isLoggedInUrl( 'http://localhost/blog/wp-login.php?action=confirm_admin_email', `${ sub }/` ) ).toBe( true );
		expect( isLoggedInUrl( 'http://localhost/wp-admin/', sub ) ).toBe( false );
		expect( isLoggedInUrl( 'http://localhost/blog/wp-login.php', sub ) ).toBe( false );
	} );
} );

/**
 * A page that stands in for Playwright's: click() goes to `landing`.
 * waitForURL() resolves when its predicate matches the URL, else it waits
 * for ever (or rejects at once with `timesOut`). The #login_error locator
 * is visible when `errorText` is set, else it waits for ever.
 */
function fakePage( { landing, errorText = null, timesOut = false } ) {
	let current = `${ BASE }/wp-login.php`;
	const filled = {};
	const never = () => new Promise( () => {} );
	return {
		filled,
		url: () => current,
		fill: async ( selector, value ) => {
			filled[ selector ] = value;
		},
		click: async () => {
			current = landing;
		},
		waitForURL: ( predicate ) => {
			if ( predicate( new URL( current ) ) ) {
				return Promise.resolve();
			}
			return timesOut ? Promise.reject( new Error( 'page.waitForURL: Timeout 30000ms exceeded.\nlogs' ) ) : never();
		},
		locator: ( selector ) => ( {
			waitFor: () => ( selector === '#login_error' && errorText !== null ? Promise.resolve() : never() ),
			innerText: async () => errorText,
		} ),
	};
}

const CREDENTIALS = { baseUrl: BASE, username: 'admin', password: 'not-the-password' };

describe( 'logIn()', () => {
	test( 'fills in the form and resolves on a page under /wp-admin/', async () => {
		const page = fakePage( { landing: `${ BASE }/wp-admin/` } );
		await expect( logIn( page, CREDENTIALS ) ).resolves.toBe( `${ BASE }/wp-admin/` );
		expect( page.filled ).toEqual( { '#user_login': 'admin', '#user_pass': 'not-the-password' } );
	} );

	test( 'resolves on the admin email check (#588)', async () => {
		const page = fakePage( { landing: CONFIRM } );
		await expect( logIn( page, CREDENTIALS ) ).resolves.toBe( CONFIRM );
	} );

	test( 'resolves on the admin email check even if it shows #login_error', async () => {
		const page = fakePage( { landing: CONFIRM, errorText: 'A notice' } );
		await expect( logIn( page, CREDENTIALS ) ).resolves.toBe( CONFIRM );
	} );

	test( 'a failed login rejects at once with the WordPress error, without the password', async () => {
		const page = fakePage( {
			landing: `${ BASE }/wp-login.php`,
			errorText: '\n  Error: The password you entered for the username admin is incorrect.\n Lost your password?  ',
		} );
		const error = await logIn( page, CREDENTIALS ).then( () => null, ( e ) => e );
		expect( error ).toBeInstanceOf( Error );
		expect( error.message ).toBe( `The login at ${ BASE }/wp-login.php failed. Check WP_USERNAME and WP_PASSWORD. WordPress says: Error: The password you entered for the username admin is incorrect. Lost your password?` );
		expect( error.message ).not.toContain( 'not-the-password' );
	} );

	test( 'no page after the login rejects with the last URL', async () => {
		const page = fakePage( { landing: `${ BASE }/somewhere-else/`, timesOut: true } );
		await expect( logIn( page, { ...CREDENTIALS, timeout: 1234 } ) ).rejects.toThrow(
			`After the login, no page under ${ BASE }/wp-admin/ and no admin email check loaded in 1234 ms. The last URL was ${ BASE }/somewhere-else/. (page.waitForURL: Timeout 30000ms exceeded.)`
		);
	} );
} );
