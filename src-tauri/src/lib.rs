use tauri_plugin_sql::{Migration, MigrationKind};

/// The one database. `sqlite:` paths resolve inside the app data directory, so
/// this lands next to the app's own config — all local, no network.
pub const DB_URL: &str = "sqlite:loops.db";

/// Dev builds work against their own file so an unreleased migration can never
/// strand the installed app (`src/db/tauri.ts` picks by build mode).
pub const DEV_DB_URL: &str = "sqlite:loops-dev.db";

/// Migrations are numbered and never edited once shipped; the SQL lives in
/// `migrations/` so the TypeScript test harness can run the exact same files.
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial schema",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "feel stamps become a 1-10 rating",
            sql: include_str!("../migrations/0002_feel_ten.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "contacts — the people at each client",
            sql: include_str!("../migrations/0003_contacts.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "how it is with each person",
            sql: include_str!("../migrations/0004_contact_rapport.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "loops become items — todo, idea, waiting",
            sql: include_str!("../migrations/0005_items.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "deadlines and check-ins learn a time of day",
            sql: include_str!("../migrations/0006_time_of_day.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "items learn notes",
            sql: include_str!("../migrations/0007_item_notes.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "task durations and the Google Calendar cache",
            sql: include_str!("../migrations/0008_calendar.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "clients you lead",
            sql: include_str!("../migrations/0009_leading_clients.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "the Productive bookings cache",
            sql: include_str!("../migrations/0010_productive.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "clients learn an email address",
            sql: include_str!("../migrations/0011_client_email.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "bookings remember their budget",
            sql: include_str!("../migrations/0012_booking_budget.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "contacts learn an email address",
            sql: include_str!("../migrations/0013_contact_email.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "GitHub pull requests, per project",
            sql: include_str!("../migrations/0014_github.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "an idea may carry a date",
            sql: include_str!("../migrations/0015_idea_dates.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// Every credential lives in the OS keychain under this service name: the
/// Google Calendar refresh token, the Productive API token and the GitHub
/// token.
const KEYCHAIN_SERVICE: &str = "nl.linku.loops";

/// All of them share one keychain item, a JSON object keyed by secret name.
/// macOS asks for the login password per item and per read, so one item read
/// once per launch means one prompt per launch.
const SECRETS_ENTRY: &str = "secrets";

/// Each secret used to be its own keychain item. They are folded into the
/// shared item the first time it is found missing.
const LEGACY_SECRET_KEYS: [&str; 3] = ["google_refresh_token", "productive_token", "github_token"];

type SecretMap = std::collections::HashMap<String, String>;

/// The secrets as read from the keychain, kept for the life of the process.
/// `None` until the first successful read; a failed or denied read leaves it
/// `None` so the next call asks again.
#[derive(Default)]
struct Secrets(std::sync::Mutex<Option<SecretMap>>);

fn keychain_read(key: &str) -> Result<Option<String>, String> {
    match keyring::Entry::new(KEYCHAIN_SERVICE, key).and_then(|entry| entry.get_password()) {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn keychain_write_all(secrets: &SecretMap) -> Result<(), String> {
    let json = serde_json::to_string(secrets).map_err(|e| e.to_string())?;
    keyring::Entry::new(KEYCHAIN_SERVICE, SECRETS_ENTRY)
        .and_then(|entry| entry.set_password(&json))
        .map_err(|e| e.to_string())
}

fn keychain_load_all() -> Result<SecretMap, String> {
    if let Some(json) = keychain_read(SECRETS_ENTRY)? {
        return serde_json::from_str(&json).map_err(|e| format!("unreadable keychain item: {e}"));
    }

    // No shared item yet: gather the old per-secret items into one. The item
    // is written even when empty, so this runs once.
    let mut secrets = SecretMap::new();
    for key in LEGACY_SECRET_KEYS {
        if let Some(value) = keychain_read(key)? {
            secrets.insert(key.to_string(), value);
        }
    }
    keychain_write_all(&secrets)?;

    // The installed app shares this keychain service with dev builds, and an
    // older install still reads the old items, so only a release build
    // removes them.
    #[cfg(not(debug_assertions))]
    for key in secrets.keys() {
        let _ = keyring::Entry::new(KEYCHAIN_SERVICE, key).and_then(|entry| entry.delete_credential());
    }
    Ok(secrets)
}

/// Runs `f` on the cached secrets, reading the keychain first if this is the
/// first call. The lock is held across the read, so calls racing at launch
/// wait for one prompt instead of raising one each.
fn with_secrets<T>(
    state: &Secrets,
    f: impl FnOnce(&mut SecretMap) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        *guard = Some(keychain_load_all()?);
    }
    f(guard.as_mut().expect("loaded above"))
}

// `async` moves these off the main thread: a keychain prompt can sit open for
// as long as the user likes and must not freeze the window behind it.

#[tauri::command(async)]
fn secret_set(state: tauri::State<'_, Secrets>, key: String, value: String) -> Result<(), String> {
    with_secrets(&state, |secrets| {
        let mut next = secrets.clone();
        next.insert(key, value);
        keychain_write_all(&next)?;
        *secrets = next;
        Ok(())
    })
}

#[tauri::command(async)]
fn secret_get(state: tauri::State<'_, Secrets>, key: String) -> Result<Option<String>, String> {
    with_secrets(&state, |secrets| Ok(secrets.get(&key).cloned()))
}

#[tauri::command(async)]
fn secret_delete(state: tauri::State<'_, Secrets>, key: String) -> Result<(), String> {
    with_secrets(&state, |secrets| {
        if !secrets.contains_key(&key) {
            return Ok(());
        }
        let mut next = secrets.clone();
        next.remove(&key);
        keychain_write_all(&next)?;
        *secrets = next;
        Ok(())
    })
}

#[tauri::command]
fn set_tray_badge(app: tauri::AppHandle, count: u32) {
    if let Some(tray) = app.tray_by_id("loops") {
        let _ = tray.set_title(if count == 0 { None } else { Some(count.to_string()) });
    }
}

/// Bring the window back. On macOS the app runs as a menu-bar accessory while
/// hidden, so showing it also restores the dock icon and ⌘-tab presence.
#[cfg(desktop)]
fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;

    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The monitor holding the mouse cursor, resolved entirely in logical points.
/// tao's cursor_position() returns logical points multiplied by the PRIMARY
/// monitor's scale factor, while monitor bounds are physical in each monitor's
/// OWN scale factor — mixing them picks the wrong screen on Retina/mixed-DPI
/// setups, so everything is normalized to logical before the hit-test.
#[cfg(desktop)]
fn monitor_under_cursor(app: &tauri::AppHandle) -> Option<tauri::Monitor> {
    let cursor = app.cursor_position().ok()?;
    let primary_scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    let point = tauri::LogicalPosition::new(cursor.x / primary_scale, cursor.y / primary_scale);

    app.available_monitors().ok()?.into_iter().find(|m| {
        let scale = m.scale_factor();
        let pos: tauri::LogicalPosition<f64> = m.position().to_logical(scale);
        let size: tauri::LogicalSize<f64> = m.size().to_logical(scale);
        point.x >= pos.x
            && point.x < pos.x + size.width
            && point.y >= pos.y
            && point.y < pos.y + size.height
    })
}

/// The capture popup: a small always-on-top window over whatever you're doing,
/// like Spotlight. Deliberately no activation-policy change — the main window
/// stays where it is and no dock icon appears.
#[cfg(desktop)]
fn show_capture(app: &tauri::AppHandle, kind: &str) {
    use tauri::{Emitter, Manager};

    if let Some(window) = app.get_webview_window("capture") {
        // Like Spotlight, the popup belongs on the screen you're looking at:
        // the one holding the cursor, not the primary. If the cursor can't be
        // read the window just keeps its previous spot. The math stays in
        // logical points end to end: handing set_position a PhysicalPosition
        // would make tao divide by the window's CURRENT screen's scale factor,
        // misplacing the window when it moves between mixed-DPI displays.
        let size = window
            .outer_size()
            .ok()
            .zip(window.scale_factor().ok())
            .map(|(size, scale)| size.to_logical::<f64>(scale));
        if let (Some(monitor), Some(size)) = (monitor_under_cursor(app), size) {
            let scale = monitor.scale_factor();
            let area = monitor.work_area();
            let origin: tauri::LogicalPosition<f64> = area.position.to_logical(scale);
            let extent: tauri::LogicalSize<f64> = area.size.to_logical(scale);
            let x = origin.x + (extent.width - size.width) / 2.0;
            let y = origin.y + (extent.height - size.height) / 2.0;
            let _ = window.set_position(tauri::LogicalPosition::new(x, y));
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit_to("capture", "capture", serde_json::json!({ "kind": kind }));
}

/// The window closes; the app stays. The tray and the global shortcut only
/// exist while the process lives, so "close" means hide, and Quit in the tray
/// menu is the real exit.
#[cfg(desktop)]
fn hide_main(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
}

#[cfg(desktop)]
fn build_tray(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;
    use tauri::Emitter;

    let open = MenuItem::with_id(app, "open", "Open Loops", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", "Capture…", true, Some("Cmd+Shift+L"))?;
    let idea = MenuItem::with_id(app, "capture-idea", "Capture Idea…", true, None::<&str>)?;
    let waiting =
        MenuItem::with_id(app, "capture-waiting", "Capture Waiting-on…", true, None::<&str>)?;
    let updates =
        MenuItem::with_id(app, "check-updates", "Check for Updates…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &capture, &idea, &waiting, &updates, &quit])?;

    // A template image: macOS ignores its colour and tints the alpha to match
    // the menu bar, so this one is flat black on transparent.
    let mark = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;

    TrayIconBuilder::with_id("loops")
        .icon(mark)
        .icon_as_template(true)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "capture" | "capture-idea" | "capture-waiting" => {
                let kind = match event.id().as_ref() {
                    "capture-idea" => "idea",
                    "capture-waiting" => "waiting",
                    _ => "todo",
                };
                show_capture(app, kind);
            }
            // The updater lives in the frontend; show the window so its
            // title bar can report what the check finds.
            "check-updates" => {
                show_main(app);
                let _ = app.emit("check-updates", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;

    Ok(())
}

/// ⌘⇧L from anywhere. Capture is only a habit if it costs nothing to reach, so
/// the shortcut is global — it opens the popup over whatever has focus and
/// leaves the main window alone.
#[cfg(desktop)]
fn register_capture_shortcut(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

    let capture = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyL);

    app.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, shortcut, event| {
                if shortcut != &capture || event.state() != ShortcutState::Pressed {
                    return;
                }
                show_capture(app, "todo");
            })
            .build(),
    )?;

    // A dev build often runs while the installed app already owns ⌘⇧L;
    // losing the shortcut is fine there, dying on startup is not.
    #[cfg(debug_assertions)]
    if let Err(e) = app.global_shortcut().register(capture) {
        eprintln!("capture shortcut unavailable (installed app holds it?): {e}");
    }
    #[cfg(not(debug_assertions))]
    app.global_shortcut().register(capture)?;
    Ok(())
}

/// A dev build beside the installed app is the same icon twice in the Dock and
/// in ⌘-tab. This gives the dev one its DEV band.
#[cfg(all(debug_assertions, target_os = "macos"))]
fn use_dev_icon() {
    use objc2::AllocAnyThread;
    use objc2_app_kit::{NSApplication, NSImage};

    let Some(mtm) = objc2::MainThreadMarker::new() else {
        return;
    };
    let bytes = objc2_foundation::NSData::with_bytes(include_bytes!("../icons/dev.png"));
    if let Some(icon) = NSImage::initWithData(NSImage::alloc(), &bytes) {
        unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&icon)) };
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_oauth::init())
        .manage(Secrets::default())
        .invoke_handler(tauri::generate_handler![
            set_tray_badge,
            secret_set,
            secret_get,
            secret_delete
        ])
        .plugin(
            // Both databases know the same migrations; only the one the
            // frontend actually loads gets touched.
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .add_migrations(DEV_DB_URL, migrations())
                .build(),
        )
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                use tauri::Manager;
                api.prevent_close();
                // Closing the popup hides only the popup; closing the main
                // window drops the app to the tray.
                if window.label() == "capture" {
                    let _ = window.hide();
                } else {
                    hide_main(window.app_handle());
                }
            }
        })
        .setup(|app| {
            #[cfg(desktop)]
            {
                // The app is never really quit (⌘Q hides), so at logout macOS
                // would record it and reopen the full window at login. Opt out:
                // the --hidden LaunchAgent is the only way in at login.
                #[cfg(target_os = "macos")]
                if let Some(mtm) = objc2::MainThreadMarker::new() {
                    objc2_app_kit::NSApplication::sharedApplication(mtm)
                        .disableRelaunchOnLogin();
                }
                // Updates come from GitHub Releases; the frontend checks at
                // startup and offers a restart when one is ready.
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                register_capture_shortcut(app.handle())?;
                build_tray(app.handle())?;

                // Launch at login so the tray and ⌘⇧L are there before the app
                // is ever opened. The login launch passes --hidden: tray only,
                // no window stealing the morning.
                app.handle().plugin(tauri_plugin_autostart::init(
                    tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                    Some(vec!["--hidden"]),
                ))?;
                // Only real installs get registered — a dev build enrolling
                // itself as a login item would outlive the session.
                #[cfg(not(debug_assertions))]
                {
                    use tauri_plugin_autostart::ManagerExt;
                    let autostart = app.autolaunch();
                    if !autostart.is_enabled().unwrap_or(false) {
                        let _ = autostart.enable();
                    }
                }
                // The window is created hidden (tauri.conf.json); a login
                // launch stays that way and drops to the menu bar, a normal
                // launch shows it. No flash either way.
                if std::env::args().any(|arg| arg == "--hidden") {
                    hide_main(app.handle());
                } else {
                    show_main(app.handle());
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // ⌘Q asks the app to exit with no code; treat it like closing the
            // window so the tray and ⌘⇧L stay alive. Quit in the tray menu
            // exits with a code and passes through.
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = &event {
                api.prevent_exit();
                hide_main(app);
            }
            // Tauri puts the bundle icon on a dev build once the event loop
            // is ready, so ours has to go on after that, not in setup.
            #[cfg(all(debug_assertions, target_os = "macos"))]
            if let tauri::RunEvent::Ready = &event {
                use_dev_icon();
            }
            // Opening the app while it is already running in the tray — the
            // Dock icon, Spotlight, a double-click in Finder — lands here.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &event {
                show_main(app);
            }
        });
}
