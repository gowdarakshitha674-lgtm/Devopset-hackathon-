import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
      cachedConfig = {
        projectId: parsed.projectId,
        appId: parsed.appId,
        apiKey: parsed.apiKey,
        authDomain: parsed.authDomain,
        firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
      };
      return cachedConfig;
    }
  }

  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    cachedConfig = {
      projectId: envProjectId,
      firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID?.trim() || '(default)',
    };
    return cachedConfig;
  }

  throw new Error('Firebase project configuration is missing or not provisioned.');
}

function getOrInitAdminApp(): App {
  const { projectId } = getFirebaseAppletConfig();
  const existingDefault = getApps().find((app) => app.name === '[DEFAULT]');
  return existingDefault ?? initializeApp({ projectId });
}

export function getAdminAuth() {
  const app = getOrInitAdminApp();
  return getAuth(app);
}

export async function verifyFirebaseIdToken(idToken: string) {
  const auth = getAdminAuth();
  return auth.verifyIdToken(idToken);
}
