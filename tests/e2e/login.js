/**
 * The WordPress login that the e2e setup (global-setup.js), the
 * screen-reader setup (tests/e2e-sr/global-setup.js) and the saved-markup
 * fixture generator (fixtures/saved-markup/generate.js) share.
 *
 * Not a spec file (Playwright runs only *.spec.js), so it registers no
 * tests. It loads no Playwright module, so Jest can test it
 * (__tests__/e2e-login.test.js in the plugin root).
 */

/**
 * Whether WordPress shows this URL only after a login that worked: a page
 * under /wp-admin/ of the site, or the admin email check.
 *
 * After the login of a user who can manage options, WordPress shows the
 * admin email check (wp-login.php?action=confirm_admin_email) instead of
 * the dashboard when the time in the admin_email_lifespan option has passed
 * (every 6 months by default, the admin_email_check_interval filter). The
 * login cookie is already set on that page, so the setup goes on from there
 * (#588). Never click "The email is correct" or "Remind me later" on it:
 * both write admin_email_lifespan.
 *
 * The plain wp-login.php that a failed login shows again does not match,
 * and neither does a wp-login.php URL that has action=confirm_admin_email
 * only inside its redirect_to.
 *
 * @param {string|URL} url     The URL of the page.
 * @param {string}     baseUrl The site, as in WP_BASE_URL (it can have a path).
 * @return {boolean} True for a page that only a login that worked shows.
 */
function isLoggedInUrl(url, baseUrl) {
	let page;
	let base;
	try {
		page = new URL(String(url));
		base = new URL(`${String(baseUrl).replace(/\/+$/, '')}/`);
	} catch (e) {
		return false;
	}
	if (page.origin !== base.origin) {
		return false;
	}
	if (page.pathname.startsWith(`${base.pathname}wp-admin/`)) {
		return true;
	}
	return page.pathname === `${base.pathname}wp-login.php` && page.searchParams.get('action') === 'confirm_admin_email';
}

/**
 * Fill in the login form of the open page (wp-login.php), submit it, and
 * wait for a page that only a login that worked shows (isLoggedInUrl()).
 *
 * A failed login shows wp-login.php again, with the error in #login_error.
 * Then this throws at once with the error text from WordPress, and does not
 * wait for the timeout.
 *
 * @param {Object} page             A Playwright page that shows wp-login.php.
 * @param {Object} options
 * @param {string} options.baseUrl  The site, as in WP_BASE_URL.
 * @param {string} options.username The user name.
 * @param {string} options.password The password. No error message of this function contains it.
 * @param {number} [options.timeout=30000] How long to wait for the page after the login, in ms.
 * @return {Promise<string>} The URL of the page after the login.
 */
async function logIn(page, { baseUrl, username, password, timeout = 30000 }) {
	await page.fill('#user_login', username);
	await page.fill('#user_pass', password);
	await page.click('#wp-submit');

	const loginError = page.locator('#login_error');
	let outcome;
	try {
		// The wait that loses keeps going until its timeout or until the
		// browser closes. Promise.race() handles its rejection.
		outcome = await Promise.race([
			page.waitForURL((url) => isLoggedInUrl(url, baseUrl), { timeout }).then(() => 'logged-in'),
			loginError.waitFor({ state: 'visible', timeout }).then(() => 'login-error'),
		]);
	} catch (error) {
		throw new Error(`After the login, no page under ${baseUrl}/wp-admin/ and no admin email check loaded in ${timeout} ms. The last URL was ${page.url()}. (${String(error && error.message).split('\n')[0]})`);
	}
	if (outcome === 'login-error' && !isLoggedInUrl(page.url(), baseUrl)) {
		const message = (await loginError.innerText()).replace(/\s+/g, ' ').trim();
		throw new Error(`The login at ${baseUrl}/wp-login.php failed. Check WP_USERNAME and WP_PASSWORD. WordPress says: ${message}`);
	}
	return page.url();
}

module.exports = { isLoggedInUrl, logIn };
