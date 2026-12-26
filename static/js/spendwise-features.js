/* Passkeys: sign in and sign up with a fingerprint, face or device PIN (WebAuthn). */
(function () {
    const showToast = (message) => window.toast(message);

    function getCsrfToken() {
        const cookies = document.cookie ? document.cookie.split('; ') : [];
        for (let i = 0; i < cookies.length; i++) {
            const parts = cookies[i].split('=');
            if (parts[0] === 'csrftoken') {
                return decodeURIComponent(parts[1]);
            }
        }
        return '';
    }

    function base64UrlToBytes(value) {
        const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
        return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
    }

    function bufferToBase64Url(buffer) {
        let binary = '';
        new Uint8Array(buffer).forEach(byte => { binary += String.fromCharCode(byte); });
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function serializePasskeyCredential(credential) {
        const response = {
            clientDataJSON: bufferToBase64Url(credential.response.clientDataJSON),
        };
        if (credential.response.attestationObject) {
            response.attestationObject = bufferToBase64Url(credential.response.attestationObject);
            response.transports = credential.response.getTransports?.() || [];
        } else {
            response.authenticatorData = bufferToBase64Url(credential.response.authenticatorData);
            response.signature = bufferToBase64Url(credential.response.signature);
            response.userHandle = credential.response.userHandle
                ? bufferToBase64Url(credential.response.userHandle)
                : null;
        }
        return {
            id: credential.id,
            rawId: bufferToBase64Url(credential.rawId),
            type: credential.type,
            authenticatorAttachment: credential.authenticatorAttachment,
            clientExtensionResults: credential.getClientExtensionResults(),
            response,
        };
    }

    async function postPasskeyJson(url, data) {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': getCsrfToken(),
            },
            body: JSON.stringify(data),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(result.message || `Passkey request failed (${response.status}).`);
            error.isServerError = true;
            throw error;
        }
        return result;
    }

    function showPasskeyStatus(message, isError = false) {
        const status = document.getElementById('passkey-status');
        if (status) {
            status.textContent = message;
            status.classList.toggle('bad', isError);
        } else {
            showToast(message);
        }
    }

    function ensurePasskeyContext() {
        if (!window.PublicKeyCredential || !navigator.credentials) {
            showPasskeyStatus('This browser does not support passkeys. Sign in with your password instead.', true);
            return false;
        }
        if (!window.isSecureContext) {
            showPasskeyStatus('Passkeys require HTTPS. Open the secure SpendWise URL and try again.', true);
            return false;
        }
        if (window.location.hostname === '127.0.0.1') {
            const localUrl = new URL(window.location.href);
            localUrl.hostname = 'localhost';
            window.location.replace(localUrl.href);
            return false;
        }
        return true;
    }

    window.triggerBiometricAuth = async function () {
        if (!ensurePasskeyContext()) return;

        try {
            showPasskeyStatus('Choose a passkey, or select “Use another device” in your browser prompt. Keep Bluetooth on to use a nearby phone.');
            const options = await postPasskeyJson('/api/passkey/challenge/', {});
            options.challenge = base64UrlToBytes(options.challenge);
            options.allowCredentials = (options.allowCredentials || []).map(item => ({
                ...item,
                id: base64UrlToBytes(item.id),
                transports: ['internal'],
            }));
            if (!options.allowCredentials.length) {
                throw new Error('No local platform passkey is registered. Sign in with your password and create one first.');
            }
            const credential = await navigator.credentials.get({ publicKey: options });
            if (!credential) {
                showPasskeyStatus('No passkey was selected. Try again or sign in with your password.', true);
                return;
            }
            if (credential.authenticatorAttachment !== 'platform') {
                showPasskeyStatus('This passkey was not supplied by a local device authenticator. Use a platform passkey such as Windows Hello.', true);
                return;
            }

            const result = await postPasskeyJson('/api/passkey/verify/', serializePasskeyCredential(credential));
            if (result.status === 'success') {
                showToast('' + (result.message || 'Passkey verified. Redirecting…'));
                setTimeout(() => {
                    window.location.href = result.redirect_url || '/dashboard/';
                }, 800);
            } else {
                showToast('' + (result.message || 'Passkey verification failed.'));
            }

        } catch (err) {
            console.warn('WebAuthn Passkey Error:', err);
            if (err.isServerError) {
                showPasskeyStatus(err.message, true);
            } else if (err.name === 'NotAllowedError') {
                showPasskeyStatus('No passkey was selected, or the request timed out. Try again or use your password.', true);
            } else if (err.name === 'AbortError') {
                showPasskeyStatus('Passkey sign-in was cancelled.', true);
            } else {
                showPasskeyStatus(err.message || 'Passkey sign-in failed. Please try again.', true);
            }
        }
    };

    window.registerPasskeyDevice = async function (deviceName = 'Biometric Passkey', username = '') {
        if (!ensurePasskeyContext()) return;

        try {
            const isSignup = Boolean(document.querySelector('[data-signup]'));
            if (isSignup && !username.trim()) {
                showPasskeyStatus('Enter a username to create your account.', true);
                document.getElementById('id_username')?.focus();
                return;
            }
            showPasskeyStatus(isSignup ? 'Creating your account passkey…' : 'Starting passkey registration…');
            const options = await postPasskeyJson('/api/passkey/register/challenge/', { username });
            options.challenge = base64UrlToBytes(options.challenge);
            options.user.id = base64UrlToBytes(options.user.id);
            options.authenticatorSelection = {
                ...options.authenticatorSelection,
                authenticatorAttachment: 'platform',
            };
            options.excludeCredentials = (options.excludeCredentials || []).map(item => ({
                ...item,
                id: base64UrlToBytes(item.id),
            }));

            const credential = await navigator.credentials.create({ publicKey: options });
            if (!credential) {
                showPasskeyStatus('Passkey registration was cancelled.', true);
                return;
            }
            if (credential.authenticatorAttachment !== 'platform') {
                showPasskeyStatus('This browser did not create a local platform passkey. Use Windows Hello or another built-in authenticator.', true);
                return;
            }

            const result = await postPasskeyJson('/api/passkey/register/verify/', {
                ...serializePasskeyCredential(credential),
                deviceName,
            });
            if (result.status === 'success' && result.redirect_url) {
                showToast('Account created with your passkey!');
                setTimeout(() => { window.location.href = result.redirect_url; }, 800);
            } else if (result.status === 'success') {
                showToast('Passkey registered successfully!');
                setTimeout(() => window.location.reload(), 1000);
            } else {
                showToast('' + (result.message || 'Passkey registration failed.'));
            }
        } catch (err) {
            console.warn('Registration error:', err);
            if (err.isServerError) {
                showPasskeyStatus(err.message, true);
            } else if (err.name === 'NotAllowedError') {
                showPasskeyStatus('Registration was cancelled or timed out. Try again.', true);
            } else {
                showPasskeyStatus(err.message || 'Passkey registration failed. Please try again.', true);
            }
        }
    };
})();
