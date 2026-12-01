const DB_NAME = 'notes';
const DB_VERSION = 1;
const STORE_NAME = 'notes';
const STORAGE_KEY = 'notes';
const MIGRATION_KEY = 'notes-indexeddb-migrated';
const API_URL = 'https://jsonplaceholder.typicode.com/posts?userId=1';

let databasePromise;
function saveToLocalStorage(items) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
        return true;
    } catch (error) {
        console.error('Не вдалося зберегти нотатки в localStorage:', error);
        return false;
    }
}
function loadFromLocalStorage() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];

        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];

        return parsed
            .map((note, index) => ({
                id: note.id ?? `legacy-${Date.now()}-${index}`,
                title: String(note.title ?? ''),
                text: String(note.text ?? note.body ?? note.excerpt ?? '')
            }))
            .filter((note) => note.title.trim() && note.text.trim());
    } catch (error) {
        console.error('Не вдалося прочитати нотатки з localStorage:', error);
        return [];
    }
}
function openDB() {
    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB недоступна в цьому браузері.'));
                return;
            }

            const request = window.indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const database = event.target.result;
                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    database.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error || new Error('Не вдалося відкрити IndexedDB.'));
            request.onblocked = () => reject(new Error('Відкриття IndexedDB заблоковане іншою вкладкою.'));
        }).catch((error) => {
            databasePromise = null;
            throw error;
        });
    }

    return databasePromise;
}
async function addItem(note) {
    const database = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).add(note);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error('Не вдалося додати нотатку.'));
        transaction.onabort = () => reject(transaction.error || new Error('Додавання нотатки перервано.'));
    });
}
async function updateItem(note) {
    const database = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).put(note);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error('Не вдалося оновити нотатку.'));
        transaction.onabort = () => reject(transaction.error || new Error('Оновлення нотатки перервано.'));
    });
}
async function getAllItems() {
    const database = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Не вдалося прочитати нотатки.'));
        transaction.onerror = () => reject(transaction.error || new Error('Помилка читання IndexedDB.'));
    });
}
async function deleteItem(id) {
    const database = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error('Не вдалося видалити нотатку.'));
        transaction.onabort = () => reject(transaction.error || new Error('Видалення нотатки перервано.'));
    });
}

function isMigrationComplete() {
    try {
        return localStorage.getItem(MIGRATION_KEY) === 'true';
    } catch (error) {
        console.error('Не вдалося прочитати прапорець міграції:', error);
        return false;
    }
}

function markMigrationComplete() {
    try {
        localStorage.setItem(MIGRATION_KEY, 'true');
    } catch (error) {
        console.error('Не вдалося зберегти прапорець міграції:', error);
    }
}
async function migrateLocalStorageToIndexedDB(databaseItems) {
    const migrationDone = isMigrationComplete();
    if (databaseItems.length > 0) {
        if (!migrationDone) markMigrationComplete();
        return databaseItems;
    }

    if (migrationDone) return databaseItems;

    const legacyItems = loadFromLocalStorage();
    if (legacyItems.length > 0) {
        const database = await openDB();
        await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            legacyItems.forEach((note) => store.put(note));
            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error || new Error('Не вдалося перенести нотатки.'));
            transaction.onabort = () => reject(transaction.error || new Error('Міграцію перервано.'));
        });
    }

    markMigrationComplete();
    return getAllItems();
}
// Кроки 3 і 11: Задокументуйте три hash-маршрути перед описом їхніх view.
const routes = [
    { path: '/', view: 'notes-list' },
    { path: '/notes/:id', view: 'note-detail' },
    { path: '/new', view: 'new-note' }
];

// Крок 4: Зіставте шлях із таблицею маршрутів і дістаньте параметр id.
function matchRoute(path) {
    const pathParts = path.split('/').filter(Boolean);

    for (const route of routes) {
        const routeParts = route.path.split('/').filter(Boolean);
        if (routeParts.length !== pathParts.length) continue;

        const params = {};
        const isMatch = routeParts.every((part, index) => {
            if (part.startsWith(':')) {
                try {
                    params[part.slice(1)] = decodeURIComponent(pathParts[index]);
                } catch {
                    params[part.slice(1)] = pathParts[index];
                }
                return true;
            }
            return part === pathParts[index];
        });

        if (isMatch) return { view: route.view, params };
    }

    return null;
}

// Крок 1: Використовуйте hash-маршрути, щоб навігація працювала без серверного fallback.
function getHashPath() {
    return window.location.hash.slice(1) || '/';
}

function App() {
    // Крок 2: Відображайте активну сторінку в спільному React-контейнері.
    const [path, setPath] = React.useState(getHashPath);
    const route = matchRoute(path);
    const [notes, setNotes] = React.useState([]);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState('');
    const [storageWarning, setStorageWarning] = React.useState('');
    const [title, setTitle] = React.useState('');
    const [text, setText] = React.useState('');
    const [editingId, setEditingId] = React.useState(null);
    const [saving, setSaving] = React.useState(false);
    const formSectionRef = React.useRef(null);
    const loadData = React.useCallback(async () => {
        setLoading(true);
        setError('');
        let indexedDBAvailable = true;
        let savedNotes = [];

        try {
            const databaseItems = await getAllItems();
            savedNotes = await migrateLocalStorageToIndexedDB(databaseItems);
            if (savedNotes.length > 0) saveToLocalStorage(savedNotes);
        } catch (databaseError) {
            console.error('IndexedDB недоступна:', databaseError);
            indexedDBAvailable = false;
            setStorageWarning('IndexedDB недоступна; використовую localStorage.');
            savedNotes = loadFromLocalStorage();
        }

        if (savedNotes.length > 0) {
            setNotes(savedNotes);
            setLoading(false);
            return;
        }

        try {
            const response = await fetch(API_URL);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const posts = await response.json();
            if (!Array.isArray(posts)) throw new Error('API повернув некоректний список нотаток.');

            const remoteNotes = posts.map((post) => ({
                id: post.id,
                title: post.title,
                text: post.body
            }));

            setNotes(remoteNotes);
            if (!saveToLocalStorage(remoteNotes)) {
                setStorageWarning('Не вдалося зберегти копію нотаток у localStorage.');
            }

            if (indexedDBAvailable) {
                try {
                    const database = await openDB();
                    await new Promise((resolve, reject) => {
                        const transaction = database.transaction(STORE_NAME, 'readwrite');
                        const store = transaction.objectStore(STORE_NAME);
                        remoteNotes.forEach((note) => store.put(note));
                        transaction.oncomplete = resolve;
                        transaction.onerror = () => reject(transaction.error || new Error('Не вдалося зберегти API-нотатки.'));
                    });
                } catch (databaseWriteError) {
                    console.error('Не вдалося зберегти API-нотатки в IndexedDB:', databaseWriteError);
                    setStorageWarning('Нотатки завантажено, але IndexedDB недоступна; збережено копію в localStorage.');
                }
            }
        } catch (requestError) {
            console.error('Не вдалося завантажити нотатки:', requestError);
            setError('Нотатки недоступні офлайн.');
        } finally {
            setLoading(false);
        }
    }, []);
    React.useEffect(() => {
        loadData();
    }, [loadData]);

    React.useEffect(() => {
        // Крок 6: Перехоплюйте кліки внутрішніх посилань і змінюйте hash без перезавантаження.
        function handleNavigationClick(event) {
            const link = event.target.closest('a[data-link]');
            if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            window.location.hash = link.getAttribute('href');
        }

        // Кроки 7 і 10: hashchange оновлює React-сторінку для навігації та кнопок браузера.
        function handleHashChange() {
            const nextPath = getHashPath();
            if (nextPath === '/new') {
                setEditingId(null);
                setTitle('');
                setText('');
            }
            setPath(nextPath);
        }

        document.addEventListener('click', handleNavigationClick);
        window.addEventListener('hashchange', handleHashChange);
        return () => {
            document.removeEventListener('click', handleNavigationClick);
            window.removeEventListener('hashchange', handleHashChange);
        };
    }, []);

    function createId() {
        return window.crypto?.randomUUID?.() ?? `note-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
    async function saveMutation(nextNotes, operation) {
        setSaving(true);
        setStorageWarning('');
        if (!saveToLocalStorage(nextNotes)) {
            setStorageWarning('Не вдалося зберегти зміни в localStorage.');
        }

        try {
            await operation();
            const storedNotes = await getAllItems();
            setNotes(storedNotes);
            if (!saveToLocalStorage(storedNotes)) {
                setStorageWarning('Нотатку збережено в IndexedDB, але не вдалося оновити localStorage.');
            }
        } catch (databaseError) {
            console.error('Не вдалося зберегти зміни в IndexedDB:', databaseError);
            setNotes(nextNotes);
            setStorageWarning('IndexedDB недоступна; зміни збережені лише в localStorage.');
        } finally {
            setSaving(false);
        }
    }
    async function handleSubmit(event) {
        event.preventDefault();
        if (!title.trim() || !text.trim()) return;

        const note = {
            id: editingId ?? createId(),
            title: title.trim(),
            text: text.trim()
        };
        const nextNotes = editingId === null
            ? [...notes, note]
            : notes.map((currentNote) => currentNote.id === editingId ? note : currentNote);

        await saveMutation(nextNotes, () => editingId === null ? addItem(note) : updateItem(note));
        setTitle('');
        setText('');
        setEditingId(null);
        if (editingId === null) window.location.hash = `#/notes/${encodeURIComponent(note.id)}`;
    }
    function handleEdit(note) {
        setEditingId(note.id);
        setTitle(note.title);
        setText(note.text);
        window.location.hash = `#/notes/${encodeURIComponent(note.id)}`;
    }
    async function handleDelete(noteId) {
        const nextNotes = notes.filter((note) => note.id !== noteId);
        await saveMutation(nextNotes, () => deleteItem(noteId));
        if (editingId === noteId) {
            setEditingId(null);
            setTitle('');
            setText('');
        }
    }

    const nearLimit = text.length >= 270;

    const selectedNote = route?.view === 'note-detail'
        ? notes.find((note) => String(note.id) === route.params.id)
        : null;
    const isEditingSelectedNote = selectedNote && editingId !== null && String(editingId) === String(selectedNote.id);

    // Крок 5: Повторно використовуйте React-відображення та завантажені нотатки.
    function renderNoteForm() {
        return (
            <section className="section" id="new" ref={formSectionRef}>
                <h2 className="section-title">{editingId === null ?
                    '\u041d\u043e\u0432\u0430 \u043d\u043e\u0442\u0430\u0442\u043a\u0430' : '\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438 \u043d\u043e\u0442\u0430\u0442\u043a\u0443'}</h2>
                <form className="form" onSubmit={handleSubmit}>
                    <label htmlFor="title" className="form-label">{'\u0417\u0430\u0433\u043e\u043b\u043e\u0432\u043e\u043a:'}</label>
                    <input id="title" className="form-input" value={title} onChange={(event) => setTitle(event.target.value)} required />
                    <label htmlFor="text" className="form-label">{'\u0422\u0435\u043a\u0441\u0442 (\u0434\u043e 300 \u0441\u0438\u043c\u0432\u043e\u043b\u0456\u0432):'}</label>
                    <textarea id="text" className={`form-input form-textarea${nearLimit ? ' near-limit' : ''}`} value={text} onChange={(event) =>
                        setText(event.target.value.slice(0, 300))} maxLength={300} required aria-describedby="text-counter" />
                    <p id="text-counter" className={`character-counter${nearLimit ? ' near-limit' : ''}`} aria-live="polite">{text.length} / 300 {'\u0441\u0438\u043c\u0432\u043e\u043b\u0456\u0432'}</p>
                    <div className="form-actions">
                        <button type="submit" className="form-button" disabled={saving}>{saving ? '\u0417\u0431\u0435\u0440\u0435\u0436\u0435\u043d\u043d\u044f...' : editingId === null ?
                            '\u0414\u043e\u0434\u0430\u0442\u0438 \u043d\u043e\u0442\u0430\u0442\u043a\u0443' : '\u0417\u0431\u0435\u0440\u0435\u0433\u0442\u0438 \u0437\u043c\u0456\u043d\u0438'}</button>
                        <button type="button" className="form-button form-button--secondary" onClick={() => {
                            setEditingId(null);
                            setTitle('');
                            setText('');
                            window.location.hash = selectedNote ? `#/notes/${encodeURIComponent(selectedNote.id)}` : '#/';
                        }}>{'\u0421\u043a\u0430\u0441\u0443\u0432\u0430\u0442\u0438'}</button>
                    </div>
                </form>
            </section>
        );
    }

    return (
        <>
            <header className="header">
                <h1 className="header-title">{'\u041c\u0435\u043d\u0435\u0434\u0436\u0435\u0440 \u043d\u043e\u0442\u0430\u0442\u043e\u043a'}</h1>
                <nav className="nav">
                    <a href="#/" className="nav-link" data-link>{'\u041c\u043e\u0457 \u043d\u043e\u0442\u0430\u0442\u043a\u0438'}</a>
                    <a href="#/new" className="nav-link" data-link>{'\u041d\u043e\u0432\u0430 \u043d\u043e\u0442\u0430\u0442\u043a\u0430'}</a>
                </nav>
            </header>
            <div className="layout-wrapper">
                <main className="main" id="app-page">
                    {/* Крок 5: Відображайте відповідну сторінку React із наявними даними нотаток. */}
                    {route?.view === 'new-note' && renderNoteForm()}
                    {route?.view === 'notes-list' && (
                        <section className="section">
                            <h2 className="section-title">{'\u041c\u043e\u0457 \u043d\u043e\u0442\u0430\u0442\u043a\u0438'}</h2>
                            {loading && <p className="loading-indicator" role="status">{'\u0417\u0430\u0432\u0430\u043d\u0442\u0430\u0436\u0435\u043d\u043d\u044f \u043d\u043e\u0442\u0430\u0442\u043e\u043a...'}</p>}
                            {error && <div className="notes-error" role="alert"><p>{error}</p><button type="button" className="form-button" onClick={loadData} disabled={loading}>{'\u041e\u043d\u043e\u0432\u0438\u0442\u0438'}</button></div>}
                            {storageWarning && <p className="storage-warning" role="status">{storageWarning}</p>}
                            <p className="notes-count">{'\u041a\u0456\u043b\u044c\u043a\u0456\u0441\u0442\u044c \u043d\u043e\u0442\u0430\u0442\u043e\u043a'}: {notes.length}</p>
                            <div className="cards-container" id="notes-list">
                                {notes.map((note) => <NoteCard key={note.id} note={note} disabled={saving} onEdit={handleEdit} onDelete={handleDelete} />)}
                            </div>
                        </section>
                    )}
                    {route?.view === 'note-detail' && selectedNote && !isEditingSelectedNote && (
                        <section className="section">
                            {/* Крок 8: Знайдіть нотатку за id і покажіть лише її деталі. */}
                            <article className="note-card note-card--full">
                                <h2 className="note-title">{selectedNote.title}</h2>
                                <p className="note-text">{selectedNote.text}</p>
                                <div className="note-actions">
                                    <button type="button" className="form-button" onClick={() => handleEdit(selectedNote)}>{'\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438'}</button>
                                    <button type="button" className="form-button form-button--danger" onClick={async () => {
                                        await handleDelete(selectedNote.id);
                                        window.location.hash = '#/';
                                    }} disabled={saving}>{'\u0412\u0438\u0434\u0430\u043b\u0438\u0442\u0438'}</button>
                                    <a className="form-button form-button--secondary" href="#/" data-link>{'\u0414\u043e \u0441\u043f\u0438\u0441\u043a\u0443'}</a>
                                </div>
                            </article>
                        </section>
                    )}
                    {route?.view === 'note-detail' && selectedNote && isEditingSelectedNote && renderNoteForm()}
                    {/* Крок 9: Покажіть сторінку помилки, якщо маршрут або id не знайдено. */}
                    {(!route || (route.view === 'note-detail' && !loading && !selectedNote)) && (
                        <section className="section">
                            <h2 className="section-title">{'\u0421\u0442\u043e\u0440\u0456\u043d\u043a\u0443 \u043d\u0435 \u0437\u043d\u0430\u0439\u0434\u0435\u043d\u043e'}</h2>
                            <a className="nav-link" href="#/" data-link>{'\u041f\u043e\u0432\u0435\u0440\u043d\u0443\u0442\u0438\u0441\u044f \u0434\u043e \u043d\u043e\u0442\u0430\u0442\u043e\u043a'}</a>
                        </section>
                    )}
                </main>
            </div>
            <footer className="footer"><p className="footer-text">{'\u0410\u0432\u0442\u043e\u0440 \u043f\u0440\u043e\u0454\u043a\u0442\u0443: \u041b\u0430\u0431\u0430 \u0406\u0432\u0430\u043d, 2026'}</p></footer>
        </>
    );
}
function NoteCard({ note, disabled, onEdit, onDelete }) {
    const [expanded, setExpanded] = React.useState(false);

    return (
        <article className="note-card note-card--cat-api">
            <h3 className="note-title">{note.title}</h3>
            <p className={`note-text note-text--expandable${expanded ? ' is-expanded' : ''}`} aria-expanded={expanded}>
                {note.text}
            </p>
            <button type="button" className="note-expand-button" onClick={() => setExpanded((value) => !value)}>
                {expanded ? 'Згорнути' : 'Читати повністю'}
            </button>
            <div className="note-actions">
                <a className="form-button form-button--secondary" href={`#/notes/${encodeURIComponent(note.id)}`} data-link>{'\u0414\u0435\u0442\u0430\u043b\u0456'}</a>
                <button type="button" className="form-button" onClick={() => onEdit(note)} disabled={disabled}>Редагувати</button>
                <button type="button" className="form-button form-button--danger" onClick={() => onDelete(note.id)} disabled={disabled}>Видалити</button>
            </div>
        </article>
    );
}
ReactDOM.createRoot(document.getElementById('root')).render(<App />);
