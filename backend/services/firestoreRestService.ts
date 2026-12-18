import { getFirebaseAppletConfig } from '../config/firebaseAdmin.ts';

function getFirestoreBaseUrl(): string {
  const { projectId, firestoreDatabaseId } = getFirebaseAppletConfig();
  const dbId = firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) return (val.arrayValue.values ?? []).map(fromFirestoreValue);
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeDoc(doc: { name?: string; fields?: Record<string, FirestoreValue> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (doc.name) {
    out.id = doc.name.split('/').pop();
  }
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

export class FirestoreRestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'FirestoreRestError';
    this.status = status;
  }
}

function clampLimit(limitCount: number): number {
  if (!Number.isFinite(limitCount)) return 25;
  return Math.min(Math.max(1, Math.floor(limitCount)), 100);
}

export async function runUserQuery(
  idToken: string,
  collectionId: string,
  uid: string,
  limitCount = 50,
  orderByField = 'createdAt',
): Promise<Record<string, unknown>[]> {
  const baseUrl = getFirestoreBaseUrl();
  const safeLimit = clampLimit(limitCount);

  const executeQuery = async (withOrder: boolean) => {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'userId' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: safeLimit,
    };

    if (withOrder) {
      structuredQuery.orderBy = [
        { field: { fieldPath: orderByField }, direction: 'DESCENDING' },
        { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
      ];
    }

    return fetch(`${baseUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
  };

  let response = await executeQuery(true);
  if (response.status === 400) {
    // Fallback if composite index is absent on Standard Edition
    response = await executeQuery(false);
  }

  if (!response.ok) {
    console.error(`Firestore REST query error (${response.status}) on ${collectionId}`);
    if (response.status === 403 || response.status === 401) {
      throw new FirestoreRestError(403, 'You are not authorized to read these records.');
    }
    throw new FirestoreRestError(502, 'Unable to load records from the database.');
  }

  const rows = (await response.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;

  return rows
    .filter((row) => Boolean(row.document))
    .map((row) => decodeDoc(row.document!));
}

export async function createDocWithServerTimestamp(
  idToken: string,
  collectionId: string,
  docId: string,
  fields: Record<string, unknown>,
  timestampFields: string[] = ['createdAt'],
): Promise<Record<string, unknown>> {
  const { projectId, firestoreDatabaseId } = getFirebaseAppletConfig();
  const dbId = firestoreDatabaseId || '(default)';
  const docName = `projects/${projectId}/databases/${dbId}/documents/${collectionId}/${docId}`;

  const encodedFields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(fields)) {
    encodedFields[k] = toFirestoreValue(v);
  }

  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`;
  const response = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: encodedFields,
          },
          currentDocument: { exists: false },
          updateTransforms: timestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME',
          })),
        },
      ],
    }),
  });

  if (!response.ok) {
    console.error(`Firestore REST write error (${response.status}) on ${collectionId}`);
    if (response.status === 403 || response.status === 401) {
      throw new FirestoreRestError(403, 'You are not authorized to save this record.');
    }
    if (response.status === 409) {
      throw new FirestoreRestError(409, 'A record with this identifier already exists.');
    }
    throw new FirestoreRestError(502, 'Unable to save record to the database.');
  }

  const result = (await response.json().catch(() => ({}))) as {
    writeResults?: Array<{ updateTime?: string }>;
  };
  const serverTime = result.writeResults?.[0]?.updateTime ?? null;

  const out: Record<string, unknown> = { id: docId, ...fields };
  if (serverTime) {
    for (const field of timestampFields) {
      out[field] = serverTime;
    }
  }
  return out;
}

export async function deleteUserDoc(
  idToken: string,
  collectionId: string,
  docId: string,
): Promise<void> {
  const baseUrl = getFirestoreBaseUrl();
  const docUrl = `${baseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`;

  const checkResponse = await fetch(docUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (checkResponse.status === 404) {
    throw new FirestoreRestError(404, 'Record not found.');
  }
  if (checkResponse.status === 403 || checkResponse.status === 401) {
    throw new FirestoreRestError(403, 'You are not authorized to delete this record.');
  }
  if (!checkResponse.ok) {
    throw new FirestoreRestError(502, 'Unable to verify record ownership before deletion.');
  }

  const deleteResponse = await fetch(docUrl, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!deleteResponse.ok) {
    console.error(`Firestore REST delete error (${deleteResponse.status}) on ${collectionId}`);
    if (deleteResponse.status === 403 || deleteResponse.status === 401) {
      throw new FirestoreRestError(403, 'You are not authorized to delete this record.');
    }
    throw new FirestoreRestError(502, 'Unable to delete record from the database.');
  }
}
