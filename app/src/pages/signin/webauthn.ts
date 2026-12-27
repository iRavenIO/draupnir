// A passkey: the options of the server for the browser, and the browser's answer for the server.
import { isRecord, textOf } from '../../api/read';

export const passkeys = () => typeof window.PublicKeyCredential === 'function';

const bytes = (value: unknown) => {
  const text = atob(textOf(value).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (one) => one.charCodeAt(0));
};

const isBuffer = (value: unknown): value is ArrayBuffer =>
  Object.prototype.toString.call(value) === '[object ArrayBuffer]';

const encode = (value: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** WebAuthn request options as JSON, with or without the wrapper `publicKey`. */
export function requestOptions(body: unknown): PublicKeyCredentialRequestOptions {
  const outer = isRecord(body) ? body : {};
  const from = isRecord(outer['publicKey']) ? outer['publicKey'] : outer;
  const id = textOf(from['rpId']);
  const timeout = from['timeout'];
  return {
    challenge: bytes(from['challenge']),
    userVerification: 'required',
    ...(id ? { rpId: id } : {}),
    ...(typeof timeout === 'number' ? { timeout } : {}),
  };
}

export function credentialJSON(credential: Credential | null) {
  if (!(credential instanceof window.PublicKeyCredential)) throw new Error('No passkey.');
  // The browser's own form where it has one.
  if (typeof credential.toJSON === 'function') return credential.toJSON();
  const response = credential.response;
  if (!('signature' in response) || !('authenticatorData' in response)) {
    throw new Error('No passkey.');
  }
  const part = (name: 'authenticatorData' | 'signature' | 'userHandle') => {
    const value: unknown = Reflect.get(response, name);
    // By its tag, not by `instanceof`: a buffer of another realm is still a buffer.
    return isBuffer(value) ? encode(value) : undefined;
  };
  return {
    id: credential.id,
    rawId: encode(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: encode(response.clientDataJSON),
      authenticatorData: part('authenticatorData'),
      signature: part('signature'),
      userHandle: part('userHandle'),
    },
    clientExtensionResults: {},
  };
}

/** WebAuthn creation options as JSON, with or without the wrapper `publicKey`. */
export function creationOptions(body: unknown): PublicKeyCredentialCreationOptions {
  const outer = isRecord(body) ? body : {};
  const from = isRecord(outer['publicKey']) ? outer['publicKey'] : outer;
  const rp = isRecord(from['rp']) ? from['rp'] : {};
  const user = isRecord(from['user']) ? from['user'] : {};
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  const id = textOf(rp['id']);
  const timeout = from['timeout'];
  return {
    challenge: bytes(from['challenge']),
    rp: { name: textOf(rp['name']), ...(id ? { id } : {}) },
    user: {
      id: bytes(user['id']),
      name: textOf(user['name']),
      displayName: textOf(user['displayName']),
    },
    pubKeyCredParams: list(from['pubKeyCredParams']).flatMap((one) =>
      typeof one['alg'] === 'number' ? [{ type: 'public-key' as const, alg: one['alg'] }] : [],
    ),
    excludeCredentials: list(from['excludeCredentials']).map((one) => ({
      type: 'public-key' as const,
      id: bytes(one['id']),
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    ...(typeof timeout === 'number' ? { timeout } : {}),
  };
}

export function newCredentialJSON(credential: Credential | null) {
  if (!(credential instanceof window.PublicKeyCredential)) throw new Error('No passkey.');
  if (typeof credential.toJSON === 'function') return credential.toJSON();
  const response = credential.response;
  const attestation: unknown = Reflect.get(response, 'attestationObject');
  if (!isBuffer(attestation)) throw new Error('No passkey.');
  return {
    id: credential.id,
    rawId: encode(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: encode(response.clientDataJSON),
      attestationObject: encode(attestation),
    },
    clientExtensionResults: {},
  };
}
