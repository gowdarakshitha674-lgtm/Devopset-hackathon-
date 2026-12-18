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

export async function runUserQuery(
  idToken: string,
  collectionId: string,
  uid: string,
  limitCount = 50,
): Promise<Record<string, unknown>[]> {
  const baseUrl = getFirestoreBaseUrl();
  const response = await fetch(`${baseUrl}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'userId' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        limit: limitCount,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Firestore query failed (${response.status}): ${errText}`);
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
    const errText = await response.text();
    throw new Error(`Firestore write failed (${response.status}): ${errText}`);
  }

  return { id: docId, ...fields };
}

export async function deleteUserDoc(
  idToken: string,
  collectionId: string,
  docId: string,
): Promise<void> {
  const baseUrl = getFirestoreBaseUrl();
  const response = await fetch(`${baseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Firestore delete failed (${response.status}): ${errText}`);
  }
}
