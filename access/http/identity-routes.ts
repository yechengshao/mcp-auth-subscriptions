import express from 'express';
import { endpoint, knownParameters, stringParameters, type AccessConfiguration } from '../config.js';
import { BrowserSessions, SessionFailure } from '../sessions.js';
import { clearSessionCookies, escapeHtml, setSessionCookies } from './cookies.js';

export function identityRoutes(config: AccessConfiguration, sessions: BrowserSessions) {
  const router = express.Router();
  router.get('/authorize', async (request, response) => {
    const started = await sessions.start('onboarding', request.query);
    setSessionCookies(config, sessions, response, started);
    response.redirect(302, started.location);
  });
  router.get('/login', async (request, response) => {
    const started = await sessions.start('management', request.query);
    setSessionCookies(config, sessions, response, started);
    response.redirect(302, started.location);
  });
  router.get('/oauth/cognito/callback', async (request, response) => {
    const callbackFields = ['state', 'code', 'error', 'error_description', 'iss'];
    const parameters = stringParameters(knownParameters(request.query, callbackFields), callbackFields);
    try {
      const result = await sessions.callback(request.headers.cookie, parameters);
      setSessionCookies(config, sessions, response, result);
      response.redirect(303, endpoint(config, result.destination));
    } catch (error) {
      if (error instanceof SessionFailure && error.code === 'login_cancelled') clearSessionCookies(config, response);
      throw error;
    }
  });
  const form = express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 12 });
  router.post('/logout', form, async (request, response) => {
    const parameters = stringParameters(request.body, ['csrf_token']);
    const context = await sessions.context(request.headers.cookie, false);
    sessions.csrf(context, request.get('origin'), parameters.csrf_token);
    await sessions.logout(context);
    clearSessionCookies(config, response);
    response.redirect(303, cognitoLogoutUrl(config));
  });
  // Cognito returns the browser here after ending its own session (logout_uri); no session is needed.
  router.get('/logout', (_request, response) => {
    clearSessionCookies(config, response);
    response.status(200).type('html').send(signedOutPage(endpoint(config, '/login')));
  });
  return router;
}

function cognitoLogoutUrl(config: AccessConfiguration) {
  const url = new URL('/logout', config.cognito.domain);
  url.searchParams.set('client_id', config.cognito.clientId);
  url.searchParams.set('logout_uri', endpoint(config, '/logout'));
  return url.toString();
}

function signedOutPage(loginUrl: string) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Signed out</title>` +
    `<body><main><h1>You are signed out</h1><p><a href="${escapeHtml(loginUrl)}">Sign in again</a></p></main></body></html>`;
}
