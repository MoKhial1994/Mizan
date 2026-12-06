import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/userinfo.email');
provider.addScope('https://www.googleapis.com/auth/userinfo.profile');

export async function signInWithGoogleWeb(): Promise<string> {
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);

  // Prefer the raw Google OAuth ID Token (aud = Web Client ID), or fall back to Firebase ID Token
  const idToken = credential?.idToken || (await result.user.getIdToken());
  if (!idToken || !idToken.startsWith('ey')) {
    throw new Error('Failed to obtain a valid ID token from Google Sign-In');
  }
  return idToken;
}

export async function signOutGoogleWeb(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // Ignore if not signed into Firebase Auth
  }
}
