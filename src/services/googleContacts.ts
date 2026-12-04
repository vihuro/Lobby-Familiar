export interface GoogleContactSuggestion {
  id: string;
  name: string;
  email: string;
  photoUrl?: string;
  source: 'contacts' | 'other';
}

interface PeopleApiPerson {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  photos?: Array<{ url?: string; default?: boolean }>;
}

interface ConnectionsResponse {
  connections?: PeopleApiPerson[];
}

interface OtherContactsResponse {
  otherContacts?: PeopleApiPerson[];
}

interface SearchContactsResponse {
  results?: Array<{ person?: PeopleApiPerson }>;
}

export class ContactsAuthError extends Error {
  constructor(message = 'Permissão de Contatos do Google expirada ou pendente.') {
    super(message);
    this.name = 'ContactsAuthError';
  }
}

let cachedUserKey: string | null = null;
let cachedContactsList: GoogleContactSuggestion[] | null = null;

export function clearGoogleContactsCache(): void {
  cachedUserKey = null;
  cachedContactsList = null;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractContactsFromPeople(
  people: PeopleApiPerson[],
  source: 'contacts' | 'other'
): GoogleContactSuggestion[] {
  const out: GoogleContactSuggestion[] = [];
  for (const person of people) {
    const emails = (person.emailAddresses || [])
      .map((e) => (e.value || '').trim().toLowerCase())
      .filter((e) => e.includes('@'));
    if (emails.length === 0) continue;

    const rawName = (person.names?.[0]?.displayName || '').trim();
    const primaryPhoto = person.photos?.find((p) => p.url && !p.default)?.url;

    for (const email of emails) {
      out.push({
        id: `${source}:${email}`,
        name: rawName || email.split('@')[0],
        email,
        photoUrl: primaryPhoto,
        source,
      });
    }
  }
  return out;
}

function mergeUniqueContacts(
  lists: GoogleContactSuggestion[][]
): GoogleContactSuggestion[] {
  const byEmail = new Map<string, GoogleContactSuggestion>();
  for (const list of lists) {
    for (const contact of list) {
      const key = contact.email.toLowerCase();
      const existing = byEmail.get(key);
      if (!existing) {
        byEmail.set(key, contact);
      } else {
        // Prefer saved 'contacts' over 'other', and prefer entries with real name/photo
        const preferNew =
          (existing.source === 'other' && contact.source === 'contacts') ||
          (!existing.photoUrl && Boolean(contact.photoUrl)) ||
          (existing.name === key.split('@')[0] &&
            contact.name !== key.split('@')[0]);
        if (preferNew) {
          byEmail.set(key, {
            ...existing,
            ...contact,
            name:
              contact.name && contact.name !== key.split('@')[0]
                ? contact.name
                : existing.name,
            photoUrl: contact.photoUrl || existing.photoUrl,
          });
        }
      }
    }
  }

  return Array.from(byEmail.values()).sort((a, b) => {
    if (a.source !== b.source) return a.source === 'contacts' ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function fetchGoogleContactsSuggestions(
  accessToken: string,
  userKey: string
): Promise<GoogleContactSuggestion[]> {
  if (cachedContactsList && cachedUserKey === userKey) {
    return cachedContactsList;
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  const [connectionsRes, otherRes] = await Promise.all([
    fetch(
      'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,photos&pageSize=300&sortOrder=LAST_MODIFIED_DESCENDING',
      { headers }
    ),
    fetch(
      'https://people.googleapis.com/v1/otherContacts?readMask=names,emailAddresses,photos&pageSize=300',
      { headers }
    ),
  ]);

  if (
    connectionsRes.status === 401 ||
    otherRes.status === 401 ||
    (connectionsRes.status === 403 && otherRes.status === 403)
  ) {
    throw new ContactsAuthError();
  }

  let savedContacts: GoogleContactSuggestion[] = [];
  if (connectionsRes.ok) {
    const data = (await connectionsRes.json()) as ConnectionsResponse;
    savedContacts = extractContactsFromPeople(
      Array.isArray(data.connections) ? data.connections : [],
      'contacts'
    );
  }

  let otherContacts: GoogleContactSuggestion[] = [];
  if (otherRes.ok) {
    const data = (await otherRes.json()) as OtherContactsResponse;
    otherContacts = extractContactsFromPeople(
      Array.isArray(data.otherContacts) ? data.otherContacts : [],
      'other'
    );
  }

  const merged = mergeUniqueContacts([savedContacts, otherContacts]);
  cachedUserKey = userKey;
  cachedContactsList = merged;
  return merged;
}

export async function searchGoogleContactsLive(
  accessToken: string,
  query: string
): Promise<GoogleContactSuggestion[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };
  const encoded = encodeURIComponent(cleanQuery);

  const [savedRes, otherRes] = await Promise.all([
    fetch(
      `https://people.googleapis.com/v1/people:searchContacts?query=${encoded}&readMask=names,emailAddresses,photos&pageSize=10`,
      { headers }
    ),
    fetch(
      `https://people.googleapis.com/v1/otherContacts:search?query=${encoded}&readMask=names,emailAddresses,photos&pageSize=10`,
      { headers }
    ),
  ]);

  if (savedRes.status === 401 || otherRes.status === 401) {
    throw new ContactsAuthError();
  }

  let saved: GoogleContactSuggestion[] = [];
  if (savedRes.ok) {
    const data = (await savedRes.json()) as SearchContactsResponse;
    const people = (data.results || [])
      .map((r) => r.person)
      .filter((p): p is PeopleApiPerson => Boolean(p));
    saved = extractContactsFromPeople(people, 'contacts');
  }

  let other: GoogleContactSuggestion[] = [];
  if (otherRes.ok) {
    const data = (await otherRes.json()) as SearchContactsResponse;
    const people = (data.results || [])
      .map((r) => r.person)
      .filter((p): p is PeopleApiPerson => Boolean(p));
    other = extractContactsFromPeople(people, 'other');
  }

  return mergeUniqueContacts([saved, other]);
}

export function filterGoogleContactSuggestions(
  contacts: GoogleContactSuggestion[],
  query: string,
  excludeEmails: Set<string>,
  limit = 6
): GoogleContactSuggestion[] {
  const normQuery = normalizeSearch(query);
  const available = contacts.filter(
    (c) => !excludeEmails.has(c.email.toLowerCase())
  );

  if (!normQuery) {
    return available.slice(0, limit);
  }

  const scored: Array<{ contact: GoogleContactSuggestion; score: number }> = [];
  for (const contact of available) {
    const normName = normalizeSearch(contact.name);
    const normEmail = normalizeSearch(contact.email);
    const nameWords = normName.split(/\s+/);

    let score = 0;
    if (normName.startsWith(normQuery)) score = 100;
    else if (normEmail.startsWith(normQuery)) score = 95;
    else if (nameWords.some((w) => w.startsWith(normQuery))) score = 85;
    else if (normName.includes(normQuery)) score = 70;
    else if (normEmail.includes(normQuery)) score = 60;

    if (score > 0) {
      if (contact.source === 'contacts') score += 5;
      scored.push({ contact, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.contact.name.localeCompare(b.contact.name, 'pt-BR'))
    .slice(0, limit)
    .map((s) => s.contact);
}
