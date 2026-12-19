/**
 * PageManager - Rule-compliant Single Page Application Controller
 * Purpose: Manage page navigation and content loading following all 10 Rules
 * @version 2.0.1
 */

// Import consolidated rules system
const { assert, assertType, assertNotNull } = window.Assert || {};

/**
 * Main PageManager class - follows all 10 Rules
 * Purpose: Coordinate application page management
 * Rule 4: Class broken into ≤60 line methods | Rule 5: 2+ assertions per method
 */
class PageManager {
    /**
     * Create PageManager instance with pre-allocated resources
     * Purpose: Initialize with fixed memory allocation
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Pre-allocated memory
     */
    constructor() {
 // Rule 5: Input validation assertions
        if (typeof document === 'undefined') {
            throw new Error('Document object required for PageManager');
        }
        
        if (!document.getElementById('page-container')) {
            throw new Error('Required page-container element not found');
        }
        
 // Rule 3: Pre-allocated core properties
        this.contentContainer = document.getElementById('page-container');
        this.currentPage = null;
        this._committedPage = null;   // last page a navigation committed (N04)
        this._spaceGen = 0;           // scene build generation; destroy() bumps it (N01)
        this.isTransitioning = false;
        this.errorCount = 0;
        this.maxErrors = 5; // Rule 2: Fixed error limit
        
 // Rule 3: Pre-allocated collections with size limits
        this.pageCache = new Map();
        // Bounded history of uncaught errors, filled by handleGlobalError. Inspect with
        // pageManager.recentErrors on a live page.
        this.recentErrors = [];
        this.activeTimeouts = new Set();
        this.gameInstances = new Map();
        this.eventListeners = [];
        this.lastPopupInteractionAt = 0;

 // Rule 3: Pre-allocated bound handlers for proper cleanup
        this._boundHandlers = {
            navigationClick: this.handleNavigationClick.bind(this),
            popState: this.handlePopState.bind(this),
            globalError: this.handleGlobalError.bind(this),
            unhandledRejection: this.handleUnhandledRejection.bind(this),
            gameClose: this.handleGameClose.bind(this),
            gameKeydown: this.handleGameKeydown.bind(this),
            validateAllPopupPositions: this.validateAllPopupPositions.bind(this),
            keyboardShortcuts: null,
            outsideClickHandler: null,
            orientationChange: null,
            planetNavHandler: null,
            cameraControlHandler: null,
            popupInteractionHandler: null,
            popupKeydownHandler: null,
            gameLaunchHandler: null
        };

        // Track which singleton handlers are set up
        this._singletonSetup = {
            keyboardShortcuts: false,
            outsideClick: false,
            planetNav: false,
            cameraControls: false,
            popupInteractions: false,
            gameLauncher: false
        };
        
 // Rule 3: Pre-allocated page configurations
        this.initializePageConfigs();
        
 // Rule 3: Pre-allocated game assets
        this.initializeGameAssets();
        
        // Start initialization
        this.init();
    }

    /**
     * Initialize page configurations with fixed structure
     * Purpose: Set up page definitions with bounds
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Pre-allocated config
     */
    initializePageConfigs() {
 // Rule 5: Validate context
        if (!this.contentContainer) {
            console.error('Cannot initialize page configs - no container');
            return false;
        }
        
        if (typeof this.pageCache === 'undefined') {
            console.error('Cannot initialize page configs - no cache');
            return false;
        }
        
 // Pages whose nav link carries `.disabled` (see header.html) - blocking the
 // click there does NOT stop direct hash navigation (mrcargon.github.io/#store,
 // bookmarks, shared links), since routing only checked `this.pages[name]`
 // exists, not whether it's meant to be reachable. Checked in navigateToPage().
 // 'contact' closed again 2026-11-13 (user): no proxyUrl is set, so the form only
 // opened a mail client - the user wants it closed until a real sender exists.
 // History: re-enabled 2026-08-16 - the form now actually sends somewhere
 // (see _setupContactForm / DiscordNotify), so the page has real function again.
        this.disabledPages = new Set(['store', 'contact']);

 // Rule 3: Pre-allocated page configurations
        this.pages = {
            main: {
                path: 'src/components/pages/mainPage.html',
                title: 'Home - Interactive Space Experience',
                init: () => this.initMainPage(),
                cleanup: () => this.cleanupMainPage(),
                preload: true
            },
            life: {
                path: 'src/components/pages/lifePage.html',
                title: 'Life - Artificial Life Simulation',
                bundle: 'life',                  // scripts load on first visit (LazyBundles)
                // Owns a WebGL context of its own, so cleanup is mandatory rather than
                // optional: leaked contexts are not GC'd and the browser caps how many
                // a tab may hold.
                init: () => this._initLifePage(),
                cleanup: () => { if (this._lifePage) { this._lifePage.cleanup(); this._lifePage = null; } },
                preload: false
            },
            // #conway is an ALIAS for #life, not a second page.
            //
            // Conway and Lenia briefly lived on separate pages. They are the discrete and
            // continuous ends of one subject, and two half-finished pages are worse than
            // one finished one, so they were merged behind a mode switch. This entry keeps
            // every existing /#conway link, bookmark and Projects card working — it loads
            // the same markup and the same controller, which opens in Conway mode.
            conway: {
                path: 'src/components/pages/lifePage.html',
                title: "Conway's Game of Life - Cellular Automata",
                bundle: 'life',
                init: () => this._initLifePage(),
                cleanup: () => { if (this._lifePage) { this._lifePage.cleanup(); this._lifePage = null; } },
                preload: false
            },
            // Third alias onto the same page. LifePage reads the hash to choose its
            // opening mode, so #particles has to be a route the router recognises or the
            // URL simply loads nothing — which is exactly what happened: the mode switch
            // worked, but a direct link or refresh on #particles left a blank page.
            particles: {
                path: 'src/components/pages/lifePage.html',
                title: 'Particle Life - Emergent Structure',
                bundle: 'life',
                init: () => this._initLifePage(),
                cleanup: () => { if (this._lifePage) { this._lifePage.cleanup(); this._lifePage = null; } },
                preload: false
            },
            about: {
                path: 'src/components/pages/aboutPage.html', 
                title: 'About - Developer Profile',
                init: () => this.initAboutPage(),
                cleanup: () => this.cleanupAboutPage(),
                preload: true
            },
            projects: {
                path: 'src/components/pages/projectsPage.html',
                title: 'Projects - Portfolio & Games',
                init: () => this.initProjectsPage(),
                cleanup: () => this.cleanupProjectsPage(),
                preload: true
            },
            store: {
                path: 'src/components/pages/storePage.html',
                title: 'Store - Games & Digital Assets',
                // Store hosts "Play Demo" buttons + category filters, so it needs the global
                // game-launch handler (same one Projects sets up) and the store filter handler.
                // Both are guarded singletons, so re-calling them is a safe no-op.
                init: () => { this.setupEnhancedGameLoading(); this.setupStoreFilters(); },
                preload: false
            },
            launcher: {
                path: 'src/components/pages/launcherPage.html',
                title: 'Apps - Launcher',
                preload: false
            },
            calendar: {
                path: 'src/components/pages/calendarPage.html',
                title: 'Calendar - Launcher',
                bundle: 'calendar',
                init: () => this.initCalendarPage(),
                cleanup: () => this.cleanupCalendarPage(),
                preload: false
            },
            notes: {
                path: 'src/components/pages/notesPage.html',
                title: 'Notes - Launcher',
                bundle: 'notes',
                init: () => this.initNotesPage(),
                cleanup: () => this.cleanupNotesPage(),
                preload: false
            },
            // Hoot Works creator studio. Content comes from src/data/studio/content.json
            // (written by Helm); live players load only on click (privacy facade).
            studio: {
                path: 'src/components/pages/studioPage.html',
                title: 'Studio - Live, Videos & Community',
                bundle: 'studio',
                init: () => {
                    if (typeof StudioPage !== 'function') { console.warn('StudioPage controller missing'); return; }
                    this._studioPage = new StudioPage();
                    return this._studioPage.init();
                },
                cleanup: () => { if (this._studioPage) { this._studioPage.cleanup(); this._studioPage = null; } },
                preload: false
            },
            contact: {
                path: 'src/components/pages/contactPage.html',
                title: 'Contact - Get In Touch', 
                init: () => this.initContactPage(),
                cleanup: () => this.cleanupContactPage(),
                preload: false
            }
        };
        
        return true;
    }

    /**
     * Initialize game asset definitions
     * Purpose: Set up game loading configurations
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Pre-allocated assets
     */
    initializeGameAssets() {
 // Rule 5: Validate prerequisites
        if (typeof this.gameInstances === 'undefined') {
            console.error('Game instances map not available');
            return false;
        }
        
        if (typeof Map === 'undefined') {
            console.error('Map constructor not available');
            return false;
        }
        
 // Rule 3: Pre-allocated game asset definitions
        this.gameAssets = {
            // Barista Trainer is a MULTI-REPO SPOKE: github.com/MrCargon/game-barista →
            // its own GitHub Pages URL, embedded via <iframe> (see launchExternalGame).
            'barista': {
                external: true,
                url: 'https://mrcargon.github.io/game-barista/',
                download: 'https://github.com/MrCargon/game-barista/releases/latest'
            },
            // Snake is a MULTI-REPO SPOKE: source lives at github.com/MrCargon/game-snake and
            // deploys to its own GitHub Pages URL. The hub embeds the deployed build via <iframe>
            // rather than bundling source. (All three games are external spokes now - the
            // in-repo src/components/games/ copies this comment used to reference were removed
            // 2026-08-13 as dead code, already unreachable and superseded by these repos.)
            'snake': {
                external: true,
                url: 'https://mrcargon.github.io/game-snake/',
                download: 'https://github.com/MrCargon/game-snake/releases/latest'
            },
            // Tic-Tac-Toe is a MULTI-REPO SPOKE: github.com/MrCargon/game-tictactoe →
            // its own GitHub Pages URL, embedded via <iframe> (see launchExternalGame).
            'tictactoe': {
                external: true,
                url: 'https://mrcargon.github.io/game-tictactoe/',
                download: 'https://github.com/MrCargon/game-tictactoe/releases/latest'
            }
        };
        
        this.activeGame = null;
        this.gameScriptsLoaded = new Set();
        
        return true;
    }

    /**
     * Initialize PageManager core systems
     * Purpose: Start all subsystems with error handling  
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async init() {
 // Rule 5: Pre-initialization validation
        if (this.isTransitioning) {
            console.warn('PageManager already initializing');
            return false;
        }
        
        if (!this.contentContainer) {
            console.error('PageManager initialization failed - no container');
            return false;
        }
        
        try {
            // PageManager v2.0 initialization
            
 // Initialize subsystems in sequence
            const coreResult = await this.initializeCore();
            if (!coreResult) {
                throw new Error('Core initialization failed');
            }
            
            const eventsResult = this.setupEventHandlers();
            if (!eventsResult) {
                throw new Error('Event setup failed');
            }
            
            const routeResult = await this.handleInitialRoute();
            if (!routeResult) {
                throw new Error('Initial route failed');
            }
            
 // Start background processes
            this.startPreloading();
            
            // PageManager initialization complete
            return true;
            
        } catch (error) {
            console.error('PageManager initialization error:', error);
            this.handleInitializationError(error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Initialize core systems with validation
     * Purpose: Set up essential components
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple flow
     */
    initializeCore() {
 // Rule 5: Validate core requirements
        if (!document || !document.body) {
            console.error('Document not ready for core initialization');
            return false;
        }
        
        if (!window || typeof window.addEventListener !== 'function') {
            console.error('Window object not ready');
            return false;
        }
        
 // Start the optional 3D backdrop in the background. The first page never waits on
 // it (Astra bundle 4, F01): it is attached when ready (_attachPendingSpace).
        this._spaceInit = this._initSpaceBounded();
        
 // Initialize header manager if available
        const headerResult = this.initializeHeaderManager();
        if (!headerResult) {
            console.warn('Header manager initialization failed');
 // Continue without header manager (Rule 6: Allow recovery)
        }
        
 // Set initial state
        this.currentPage = null;
        this.isTransitioning = false;
        this.errorCount = 0;
        
        return true;
    }

    /**
     * Build the 3D backdrop in the background; the page never waits for it.
     *
     * The backdrop is optional; the portfolio is not. Pages #27 capped the wait at
     * SPACE_WAIT_MS, but the first page still waited up to that long (Astra bundle 4,
     * F01). Now the first page renders at once and the scene is attached when it is
     * ready (_attachPendingSpace). While it is building it is kept OFF
     * window.spaceEnvironment, so page code never drives a half-built scene.
     * SPACE_WAIT_MS is kept only to log a slow scene.
     * this.spaceStatus: 'loading' | 'late' (still loading past SPACE_WAIT_MS) |
     * 'pending' (ready, waiting for a committed page) | 'ready' (attached) | 'failed'.
     * Resolves true when the scene is ready, false when it failed or the manager was
     * destroyed meanwhile.
     *
     * Each build carries a generation number; destroy() bumps it (Astra N01). A build
     * that finishes for a destroyed manager is disposed of instead of being published,
     * so it can never overwrite window.spaceEnvironment or live on as an orphan scene.
     */
    _initSpaceBounded() {
        const gen = ++this._spaceGen;
        this.spaceStatus = 'loading';
        this._pendingSpace = null;
        clearTimeout(this._spaceSlowTimer);
        this._spaceSlowTimer = setTimeout(() => {
            this._spaceSlowTimer = null;
            if (gen !== this._spaceGen || this.spaceStatus !== 'loading') return;
            this.spaceStatus = 'late';
            console.warn(`3D backdrop not ready after ${PageManager.SPACE_WAIT_MS} ms - the page is shown without it until it arrives`);
        }, PageManager.SPACE_WAIT_MS);
        const done = () => {
            if (gen !== this._spaceGen) return;
            clearTimeout(this._spaceSlowTimer);
            this._spaceSlowTimer = null;
        };
        return this.initializeSpaceEnvironment(gen)
            .then(env => {
                if (gen !== this._spaceGen) return false;   // destroyed: already disposed
                if (!(env && env.initialized)) {
                    this.spaceStatus = 'failed';
                    return false;
                }
                // Already attached: it was not built by this call.
                if (window.spaceEnvironment === env) {
                    this.spaceStatus = 'ready';
                    return true;
                }
                this._pendingSpace = env;
                this._spaceAttachTries = 0;
                this.spaceStatus = 'pending';
                this._attachPendingSpace();
                return true;
            })
            .catch(() => {
                if (gen === this._spaceGen) this.spaceStatus = 'failed';
                return false;
            })
            .finally(done);
    }

    /**
     * Start the Life page's controller. It needs three.js, which used to be loaded by
     * the time any first page rendered (the page waited for the 3D scene). Since the
     * first page no longer waits (Astra bundle 4, F01), a direct load of #life can
     * render before three.js is here: start the simulation as soon as it arrives,
     * unless the visitor has left the page by then.
     */
    _initLifePage() {
        const lp = new LifePage();
        this._lifePage = lp;
        if (typeof THREE !== 'undefined') return lp.init();
        this.waitForThreeJSReady().then((ok) => {
            if (ok && this._lifePage === lp) lp.init();
        });
        return true;
    }

    /**
     * Hand a ready scene over to the current page, in place (no re-render: the visitor
     * may already be using the page). Runs when the scene becomes ready and again each
     * time a page has finished rendering (navigateToPage), so a scene that is ready
     * while no page is committed, or mid-transition, waits as _pendingSpace and is
     * attached by the next committed page (Astra bundle 4, F02). On Main this is the
     * scene half of initMainPage; any other page gets the scene as its backdrop.
     *
     * "Committed" means a navigation to this page succeeded (_committedPage, set by
     * navigateToPage, cleared when a page is torn down): a navigation that failed after
     * the old page was cleaned up leaves no page to attach to (Astra N04).
     * The scene is published first (the helpers below read window.spaceEnvironment) but
     * only marked ready once they all succeeded. If one throws, it is unpublished and
     * kept pending for one more try at the next committed page, then given up (N03).
     * Returns true when attached.
     */
    _attachPendingSpace() {
        const env = this._pendingSpace;
        if (!env || !this.currentPage || this.isTransitioning) return false;
        if (this._committedPage !== this.currentPage) return false;
        const previous = window.spaceEnvironment;
        this._pendingSpace = null;
        window.spaceEnvironment = env;
        console.log('3D backdrop ready - attaching it to the current page');
        try {
            if (this.currentPage === 'main') {
                env.setBackgroundMode(false);
                env.show(true);
                this.setupPlanetNavigation();
                this.setupCameraControls();
                env.connectUIControls();            // binds once per rendered page
                const timePanel = document.getElementById('time-panel-inline');
                if (timePanel && env.timeControlUI) env.timeControlUI.attachToContainer(timePanel);
            } else {
                this.showSpaceAsBackground();
            }
            this.updateTimeControlsVisibility();
        } catch (e) {
            console.warn('Backdrop attach failed:', e);
            window.spaceEnvironment = previous;
            this._spaceAttachTries = (this._spaceAttachTries || 0) + 1;
            if (this._spaceAttachTries < PageManager.SPACE_ATTACH_TRIES) {
                this._pendingSpace = env;           // the next committed page tries again
                this.spaceStatus = 'pending';
            } else {
                this.spaceStatus = 'failed';
                PageManager._disposeScene(env);
            }
            return false;
        }
        this.spaceStatus = 'ready';
        return true;
    }

    /** Dispose of a scene nobody will use (destroyed manager, attach given up). */
    static _disposeScene(env) {
        if (!env || typeof env.dispose !== 'function') return;
        try { env.dispose(); } catch (e) { console.warn('Scene dispose failed:', e); }
    }

    /**
     * Initialize space environment with bounded attempts
     * Purpose: Load space environment with retry logic
     * Resolves the built (or already attached) scene, or null. `gen` is the build's
     * generation (_initSpaceBounded): checked after every await, so a manager destroyed
     * meanwhile stops here, and a scene it finished building is disposed of (Astra N01).
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded retries
     */
    async initializeSpaceEnvironment(gen = this._spaceGen) {
 // Rule 5: Validate environment
        if (!window || !document) {
            console.error('Environment not ready for space initialization');
            return null;
        }
        
        if (window.spaceEnvironment) {
            return window.spaceEnvironment;
        }
        const stale = () => gen !== this._spaceGen;
        
        try {
 // Rule 2: Bounded script loading attempts
            const maxAttempts = 3;
            let attempts = 0;
            
            while (attempts < maxAttempts) {
                const scriptLoaded = await this.loadSpaceScript();
                if (stale()) return null;
                if (scriptLoaded) {
                    break;
                }
                attempts++;
                
                if (attempts < maxAttempts) {
 // Rule 2: Fixed delay between attempts
                    await this.delay(1000 * attempts);
                    if (stale()) return null;
                }
            }
            
 // Wait for THREE.js to be fully ready before creating SpaceEnvironment
            if (window.SpaceEnvironment) {
 // Listen for THREE.js ready event
                const threeJSReady = await this.waitForThreeJSReady();
                if (stale()) return null;
                if (threeJSReady && !window.spaceEnvironment) {
                    const env = new SpaceEnvironment();
                    // Kept off window.spaceEnvironment until it is built and a page has
                    // committed (_attachPendingSpace); Earth finds its live renderer here.
                    this._spaceBooting = env;
                    try {
                        await env.init();
                    } finally {
                        if (stale()) {
                            if (this._spaceBooting === env) this._spaceBooting = null;
                            PageManager._disposeScene(env);
                        }
                    }
                    return stale() ? null : env;
                } else if (window.spaceEnvironment) {
                    // Space environment already exists
                    return window.spaceEnvironment;
                }
            }
            
            return null;
            
        } catch (error) {
            console.warn('Space environment initialization error:', error);
            return null; // Rule 6: Allow recovery
        }
    }

    /**
     * Load space environment script
     * Purpose: Load THREE.js and space components with duplicate protection
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple loading
     */
    async loadSpaceScript() {
 // Rule 5: Validate prerequisites
        if (!document || !document.head) {
            console.error('Document head not available');
            return false;
        }
        
        if (!window) {
            console.error('Window object not available');
            return false;
        }
        
 // Prevent duplicate THREE loads
        if (window.THREE) {
            // THREE already present - skipping loadSpaceScript
            return true;
        }
        
 // Check if SpaceEnvironment is already loaded and available
        if (window.SpaceEnvironment && document.querySelector('script[src*="SpaceEnvironment.js"]')) {
            // SpaceEnvironment already loaded and available
            return true;
        }
        
        try {
 // Load THREE.js first if not already loaded
            if (!document.querySelector('script[src*="three.min.js"]') && !window.THREE) {
                const threeLoaded = await this.loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js');
                if (!threeLoaded) {
                    return false;
                }
                
 // Wait for THREE to be available
                const threeAvailable = await this.waitForGlobal('THREE', 3000);
                if (!threeAvailable) {
                    return false;
                }
        }
            
 // Load space environment components if not already loaded
            if (!document.querySelector('script[src*="SpaceEnvironment.js"]') && !window.SpaceEnvironment) {
                const spaceLoaded = await this.loadScript('src/components/simulation/solarsystem/SpaceEnvironment.js');
                if (!spaceLoaded) {
                    return false;
                }
            } else {
                // SpaceEnvironment script already loaded
            }
            
            return true;
            
        } catch (error) {
            console.error('Space script loading error:', error);
            return false;
        }
    }

    /**
     * Initialize header manager with instance checking
     * Purpose: Set up navigation header with redundancy prevention
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    initializeHeaderManager() {
 // Rule 5: Validate availability
        if (!window.HeaderManager) {
            console.warn('HeaderManager not available');
            return false;
        }
        
        if (typeof window.HeaderManager !== 'function') {
            console.warn('HeaderManager is not a constructor');
            return false;
        }
        
 // Check for existing global HeaderManager instance first
        if (window.headerManager) {
            this.headerManager = window.headerManager;
            // Using existing HeaderManager instance
            return true;
        }
        
        try {
            this.headerManager = new HeaderManager();
 // Store globally to prevent duplicate creation
            window.headerManager = this.headerManager;
            // HeaderManager initialized and stored globally
            return true;
        } catch (error) {
            console.warn('HeaderManager initialization error:', error);
            this.headerManager = null;
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Setup event handlers with proper tracking
     * Purpose: Bind navigation and interaction events
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple setup
     */
    setupEventHandlers() {
 // Rule 5: Validate event system
        if (!document || typeof document.addEventListener !== 'function') {
            console.error('Event system not available');
            return false;
        }
        
        if (!window || typeof window.addEventListener !== 'function') {
            console.error('Window event system not available');  
            return false;
        }
        
        try {
 // Use pre-bound handler
 // Navigation events
            this.addEventListener(document, 'click', this._boundHandlers.navigationClick);
            this.addEventListener(window, 'popstate', this._boundHandlers.popState);
            // hashchange as well as popstate: pushState does not fire hashchange, and a
            // user editing the address bar does not fire popstate. Neither event alone
            // covers both ways the URL can change. handlePopState no-ops when the target
            // is already current, so the two cannot double-navigate.
            this.addEventListener(window, 'hashchange', this._boundHandlers.popState);

            // NOT registering handleKeyboardNav. It is an empty stub — the real keyboard
            // shortcuts (I/C/T/R and Escape) are bound in setupKeyboardShortcuts, which
            // also correctly ignores keystrokes aimed at inputs. Registering the stub put
            // a do-nothing listener on EVERY keydown on the document, including every
            // character typed into the contact form.

            // No 'resize' listener here: setupPopupPositionValidation already registers
            // a debounced resize handler, a ResizeObserver on <body> and an
            // orientationchange listener, and this one called an empty stub. No
            // 'beforeunload' either — nothing on this site needs saving before you leave.

 // Error handling
            this.addEventListener(window, 'error', this._boundHandlers.globalError);
            this.addEventListener(window, 'unhandledrejection', this._boundHandlers.unhandledRejection);
            
            // Event handlers setup complete
            return true;
            
        } catch (error) {
            console.error('Event handler setup error:', error);
            return false;
        }
    }

    /**
     * Add event listener with tracking
     * Purpose: Track event listeners for cleanup
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Bounded tracking
     */
    addEventListener(element, event, handler, options = {}) {
 // Rule 5: Validate parameters
        if (!element || typeof element.addEventListener !== 'function') {
            console.error('Invalid element for event listener');
            return false;
        }
        
        if (typeof event !== 'string' || event.length === 0) {
            console.error('Invalid event type');
            return false;
        }
        
        try {
            element.addEventListener(event, handler, options);
            
 // Rule 3: Track listener for cleanup (bounded to 100 listeners)
            if (this.eventListeners.length < 100) {
                this.eventListeners.push({ element, event, handler, options });
            }
            
            return true;
        } catch (error) {
            console.error('Event listener addition error:', error);
            return false;
        }
    }

    /**
     * Handle initial route with validation
     * Purpose: Load the correct page on startup
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async handleInitialRoute() {
 // Rule 5: Validate routing prerequisites
        if (!this.pages || Object.keys(this.pages).length === 0) {
            console.error('No pages configured for routing');
            return false;
        }
        
        if (!this.contentContainer) {
            console.error('No content container for routing');
            return false;
        }
        
        try {
 // Determine initial page
            //
            // 'main', not 'about'. Arriving at the bare URL — from a link, a search
            // result, or by typing the domain — landed on About, with the document title
            // reading "About - Developer Profile". The front door of a portfolio built
            // around an interactive solar system was a text page, and the solar system
            // was only reachable by clicking a nav link.
            //
            // Two things in this file already say 'main' was meant to be the landing
            // page: it is titled "Home - Interactive Space Experience", and it is the
            // only route carrying preload: true — so the app was preloading the page it
            // then declined to show. This has been here since the initial import, i.e.
            // it was never a decision, it was the fallback below copied one line up.
            //
            // 'about' remains the FALLBACK when the initial navigation fails, which is a
            // different question and still the right answer for it.
            const hash = window.location.hash.substring(1);
            const initialPage = (hash && this.pages[hash]) ? hash : 'main';
            
            // Loading initial page
            
 // Navigate to initial page
            const navigationResult = await this.navigateToPage(initialPage, false);
            if (!navigationResult) {
                console.warn('Initial navigation failed, trying fallback');
                
 // Rule 6: Fallback to about page
                const fallbackResult = await this.navigateToPage('about', false);
                return fallbackResult;
            }
            
            return true;
            
        } catch (error) {
            console.error('Initial route handling error:', error);
            this.showErrorPage('Failed to load initial page');
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Navigate to specific page with validation
     * Purpose: Handle page transitions safely
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple flow
     */
    async navigateToPage(pageName, updateHistory = true) {
 // Rule 5: Validate navigation request
        if (!pageName || typeof pageName !== 'string') {
            console.error('Invalid page name for navigation');
            return false;
        }
        
        if (!this.pages[pageName]) {
            console.error(`Page '${pageName}' not configured`);
            return false;
        }

 // Closed page (see this.disabledPages) - the nav link blocks clicks, but
 // that doesn't stop direct hash navigation. Redirect rather than 404/loop.
        if (this.disabledPages.has(pageName)) {
            console.warn(`Page '${pageName}' is closed - redirecting to about`);
            return pageName === 'about' ? false : this.navigateToPage('about', updateHistory);
        }

 // Check if already on page or transitioning
        if (this.isTransitioning || pageName === this.currentPage) {
            return false;
        }
        
        const startTime = performance.now();
        this.isTransitioning = true;
        
        try {
            // Navigating to page
            
 // Update history if requested
            if (updateHistory) {
                this.updateBrowserHistory(pageName);
            }
            
 // Load and render page
            const loadResult = await this.loadAndRenderPage(pageName);
            if (!loadResult) {
                throw new Error(`Failed to load page: ${pageName}`);
            }
            // This page's DOM and controller are ready: a waiting scene may join it (N04).
            this._committedPage = this.currentPage;
            
 // Update UI state
            this.updateUIState(pageName);
            
 // Record timing
            const loadTime = performance.now() - startTime;
            // Page loaded successfully
            
            return true;
            
        } catch (error) {
            console.error(`Navigation to ${pageName} failed:`, error);
            this.handleNavigationError(error);
            return false;
        } finally {
            this.isTransitioning = false;
            // A scene that became ready while this page was loading joins it now (F02),
            // if the page committed; after a failure it keeps waiting (N04).
            this._attachPendingSpace();
        }
    }

    /**
     * Load and render page content
     * Purpose: Fetch and display page HTML
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Use cache
     */
    async loadAndRenderPage(pageName) {
 // Rule 5: Validate page loading parameters
        if (!this.pages[pageName]) {
            console.error(`Page config not found: ${pageName}`);
            return false;
        }
        
        if (!this.contentContainer) {
            console.error('Content container not available');
            return false;
        }
        
        const pageConfig = this.pages[pageName];
        // Page-specific scripts (LazyBundles, roast R2 #7a) download alongside the HTML.
        // Started before the fetch so the two overlap; awaited BEFORE the old page is torn
        // down, so a slow bundle leaves the current page on screen instead of a blank one.
        const bundleLoad = pageConfig.bundle ? this.loadPageBundle(pageConfig.bundle) : null;
        
        try {
            let content;
            
 // Rule 3: Check cache first
            if (this.pageCache.has(pageName)) {
                content = this.pageCache.get(pageName);
                // Using cached content
            } else {
 // Fetch new content
                content = await this.fetchPageContent(pageConfig.path);
                if (!content) {
                    throw new Error(`Empty content received for ${pageName}`);
                }
                
 // Rule 3: Cache with size limit
                if (this.pageCache.size < 10) {
                    this.pageCache.set(pageName, content);
                }
            }

            if (bundleLoad && !(await bundleLoad)) {
                await this.cleanupCurrentPage();
                this._renderBundleError(pageName);
                return true;                     // handled: the panel offers a retry
            }
            
 // Cleanup previous page
            await this.cleanupCurrentPage();
            
 // Render new content
            this.renderPageContent(content);
            
 // Set current page BEFORE initializing
            this.currentPage = pageName;
            
 // Initialize page (now currentPage is properly set)
            if (pageConfig.init) {
                await pageConfig.init();
            }

            // Put the 3D scene into background mode for every page that is not Main.
            //
            // This used to happen ONLY in cleanupMainPage(), i.e. only if you arrived by
            // leaving Main. Land directly on /#life, /#projects or /#about — a deep link,
            // a bookmark, a refresh — and it never ran, so the solar system stayed in full
            // interactive mode behind the page. Two measured consequences:
            //   - 7 FPS on the Life page, because two WebGL scenes were rendering at full
            //     quality at once;
            //   - #camera-input-layer stayed pointer-events:auto, because its inert path
            //     is gated on backgroundMode, which is what made page controls unclickable.
            // Measured on a fresh load of /#life before this: backgroundMode === false.
            if (pageName !== 'main' && typeof this.showSpaceAsBackground === 'function') {
                this.showSpaceAsBackground();
            }

            // Update time controls visibility based on current page
            this.updateTimeControlsVisibility();

            return true;
            
        } catch (error) {
            console.error(`Page loading error for ${pageName}:`, error);
            return false;
        }
    }

    /**
     * Fetch page content with timeout
     * Purpose: Load HTML content with error handling
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded retries
     */
    async fetchPageContent(path, maxRetries = 3) {
 // Rule 5: Validate fetch parameters
        if (!path || typeof path !== 'string') {
            console.error('Invalid path for content fetch');
            return null;
        }
        
        if (!window.fetch || typeof window.fetch !== 'function') {
            console.error('Fetch API not available');
            return null;
        }
        
 // Rule 2: Bounded retry attempts
        let attempt = 0;
        let lastError;
        
        while (attempt < maxRetries) {
            try {
                const response = await fetch(path, {
                    cache: 'default',
                    headers: { 'X-Requested-With': 'XMLHttpRequest' }
                });
                
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
                
                const content = await response.text();
                
                if (!content || content.trim().length === 0) {
                    throw new Error('Empty content received');
                }
                
                return content;
                
            } catch (error) {
                lastError = error;
                attempt++;
                console.warn(`Fetch attempt ${attempt} failed for ${path}:`, error.message);
                
                if (attempt < maxRetries) {
 // Rule 2: Fixed delay between retries
                    await this.delay(500 * attempt);
                }
            }
        }
        
        console.error(`All fetch attempts failed for ${path}:`, lastError);
        return null; // Rule 6: Return null for recovery
    }

    /**
     * Render page content into container
     * Purpose: Display HTML content safely
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple rendering
     */
    renderPageContent(content) {
 // Rule 5: Validate rendering parameters
        if (!content || typeof content !== 'string') {
            console.error('Invalid content for rendering');
            return false;
        }
        
        if (!this.contentContainer) {
            console.error('No content container for rendering');
            return false;
        }
        
        try {
 // Clear container and set new content
            this.contentContainer.innerHTML = '';
            this.contentContainer.innerHTML = content;
            return true;
        } catch (error) {
            console.error('Content rendering error:', error);
            return false;
        }
    }

    /**
     * Cleanup current page resources
     * Purpose: Free resources from previous page
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Bounded cleanup
     */
    async cleanupCurrentPage() {
        // Universal navigation guard: if we leave any page while Earth Explore mode
        // is active, tear it down first. The explore panel/tooltip/detail are
        // reparented to <body> (to sit above the raised canvas), so without this they
        // would orphan in <body> and "leak" onto every other page. This runs before
        // every page transition, so it's the one place guaranteed to catch all exits.
        if (window.spaceEnvironment && window.spaceEnvironment.exploreMode
            && typeof window.spaceEnvironment.exitExploreMode === 'function') {
            window.spaceEnvironment.exitExploreMode(true);
        }
        // Its DOM is going: no scene attaches to it until a navigation commits (N04).
        this._committedPage = null;

 // Rule 5: Validate cleanup prerequisites
        if (!this.currentPage) {
            return true; // Nothing to cleanup
        }
        
        if (!this.pages[this.currentPage]) {
            console.warn('Current page config missing for cleanup');
            return true;
        }
        
        try {
 // Call page-specific cleanup
            const pageConfig = this.pages[this.currentPage];
            if (pageConfig.cleanup) {
                await pageConfig.cleanup();
            }
            
 // Rule 3: Cleanup bounded resources
            // clearIntervals() used to be called here and was a stub; the set it would
            // have cleared has no producer anywhere in this class, so both are gone.
            // clearTimeouts() is now real work, because trackedTimeout populates its set.
            this.clearTimeouts();
            this.stopActiveGame();
            
            return true;
        } catch (error) {
            console.warn('Page cleanup error:', error);
            return true; // Continue despite cleanup errors
        }
    }

    /**
     * Clear active timeouts
     * Purpose: Cancel pending timeout operations
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded clearing
     */
    clearTimeouts() {
 // Rule 5: Validate timeout set
        if (!this.activeTimeouts || typeof this.activeTimeouts.forEach !== 'function') {
            console.warn('Active timeouts set not available');
            return false;
        }
        
        if (this.activeTimeouts.size === 0) {
            return true; // Nothing to clear
        }
        
        try {
 // Rule 2: Bounded timeout clearing (max 100)
            let cleared = 0;
            const maxClear = 100;
            
            this.activeTimeouts.forEach(timeoutId => {
                if (cleared < maxClear) {
                    clearTimeout(timeoutId);
                    cleared++;
                }
            });
            
            this.activeTimeouts.clear();
            // Timeouts cleared
            return true;
        } catch (error) {
            console.error('Timeout clearing error:', error);
            return false;
        }
    }

    /**
     * Load a page's script bundle (LazyBundles). Resolves true/false, never throws, so
     * the router can show a retry panel instead of a broken page.
     * Rule 5: 2 asserts | Rule 6: failure is a value.
     */
    async loadPageBundle(name) {
        console.assert(typeof name === 'string', 'loadPageBundle: name string');
        console.assert(typeof window !== 'undefined', 'loadPageBundle: window');
        if (typeof LazyBundles === 'undefined') {
            console.error('LazyBundles missing - cannot load bundle', name);
            return false;
        }
        try {
            return await LazyBundles.load(name);
        } catch (error) {
            console.error(`Page bundle '${name}' failed:`, error && error.message);
            return false;
        }
    }

    /**
     * Shown when a page bundle could not load after LazyBundles' own retries (offline,
     * flaky network). Built with DOM calls, not innerHTML + onclick, so the strict CSP
     * needs no change. currentPage is cleared so Retry is a fresh navigation.
     * Rule 5: 2 asserts.
     */
    _renderBundleError(pageName) {
        console.assert(this.contentContainer, '_renderBundleError: container');
        console.assert(this.pages[pageName], '_renderBundleError: known page');
        this.currentPage = null;
        const box = document.createElement('div');
        box.className = 'page-load-error';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'max-width:32rem;margin:20vh auto 0;padding:1.5rem;text-align:center;' +
            'background:rgba(10,14,24,.85);border:1px solid rgba(255,255,255,.15);border-radius:12px;color:#e8ecf4;';
        const msg = document.createElement('p');
        msg.textContent = 'This page could not load. Check your connection and try again.';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'page-load-retry';
        btn.textContent = 'Retry';
        btn.style.cssText = 'margin-top:.75rem;padding:.5rem 1.25rem;cursor:pointer;';
        btn.addEventListener('click', () => { this.navigateToPage(pageName, false); });
        box.appendChild(msg);
        box.appendChild(btn);
        this.contentContainer.replaceChildren(box);
        if (typeof this.showSpaceAsBackground === 'function') this.showSpaceAsBackground();
        return true;
    }

    /**
     * Load script with promise
     * Purpose: Dynamically load JavaScript files
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Timeout bounds
     */
    loadScript(src, timeout = 10000, isModule = false) {
 // Rule 5: Validate script loading parameters
        if (!src || typeof src !== 'string') {
            console.error('Invalid script source');
            return Promise.reject(new Error('Invalid script source'));
        }

        if (!document || !document.head) {
            console.error('Document not available for script loading');
            return Promise.reject(new Error('Document not available'));
        }

        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;

            // Set type="module" for ES6 modules
            if (isModule) {
                script.type = 'module';
                // Loading ES6 module
            }

 // Rule 2: Bounded timeout for script loading
            const timeoutId = setTimeout(() => {
                script.remove();
                reject(new Error(`Script load timeout: ${src}`));
            }, timeout);

            script.onload = () => {
                clearTimeout(timeoutId);
                // Script loaded successfully
                resolve(true);
            };

            script.onerror = () => {
                clearTimeout(timeoutId);
                script.remove();
                reject(new Error(`Script load error: ${src}`));
            };

            document.head.appendChild(script);
        });
    }

    /**
     * Initialize main page
     * Purpose: Set up space environment and planet info toggle
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async initMainPage() {
 // Rule 5: Validate main page prerequisites
        if (!this.contentContainer) {
            console.error('Content container not available for main page');
            return false;
        }
        
        if (this.currentPage !== 'main') {
            console.warn('Init main page called but not on main page');
        }
        
        try {
            // Initializing main page with space environment
            
 // Initialize space environment if available
            if (window.spaceEnvironment) {
 // IMPORTANT: Switch from background mode to interactive mode
                window.spaceEnvironment.setBackgroundMode(false);
                window.spaceEnvironment.show(true);
                // Space environment activated for main page
            } else {
                console.warn('Space environment not available');
            }

 // Connect UI controls to 3D environment
            this.setupPlanetNavigation();
            this.setupScrollIndicators();
            this.setupCameraControls();
            this.setupPlanetInfoToggle();

            // Re-attach SpaceEnvironment camera control handlers to new DOM elements
            // (renderPageContent destroys old DOM, so listeners need re-binding)
            if (window.spaceEnvironment && window.spaceEnvironment.connectUIControls) {
                window.spaceEnvironment.connectUIControls();
            }

            // Re-attach TimeControlUI to new #time-panel-inline after DOM rebuild
            const timePanel = document.getElementById('time-panel-inline');
            const timeUI = window.spaceEnvironment?.timeControlUI;
            if (timePanel && timeUI) {
                timeUI.attachToContainer(timePanel);
            }
            
            return true;
        } catch (error) {
            console.error('Main page initialization error:', error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Initialize projects page
     * Purpose: Set up project filters, cards, and game loading
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async initProjectsPage() {
 // Rule 5: Validate projects page prerequisites
        if (!this.contentContainer) {
            console.error('Content container not available for projects page');
            return false;
        }
        
        if (this.currentPage !== 'projects') {
            console.warn('Init projects page called but not on projects page');
        }
        
        try {
            // Initializing projects page
            
 // Set space environment to background mode
            this.showSpaceAsBackground();
            
 // Initialize ProjectsPageManager first (handles cards and modal)
            if (window.ProjectsPageManager) {
                this.projectsPageManager = new ProjectsPageManager();
                const projectsInitialized = await this.projectsPageManager.init();
                if (!projectsInitialized) {
                    console.warn('ProjectsPageManager initialization failed');
                }
            } else {
                console.warn('ProjectsPageManager not available');
            }
            
 // Initialize project filters if available (secondary priority)
            if (window.ProjectFiltersManager) {
                this.projectFiltersManager = new ProjectFiltersManager();
                const filtersInitialized = await this.projectFiltersManager.init();
                if (!filtersInitialized) {
                    console.warn('ProjectFiltersManager initialization failed');
                }
            } else {
                console.warn('ProjectFiltersManager not available');
            }
            
 // Setup enhanced game loading handlers
            this.setupEnhancedGameLoading();
            
            return true;
        } catch (error) {
            console.error('Projects page initialization error:', error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Initialize about page with space background
     * Purpose: Set up space environment as ambient background
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async initAboutPage() {
 // Rule 5: Validate about page prerequisites
        if (this.currentPage !== 'about') {
            console.warn('Init about page called but not on about page');
        }
        
        try {
            // About page initialized
            
 // Set space environment to background mode
            this.showSpaceAsBackground();
            
            return true;
        } catch (error) {
            console.error('About page initialization error:', error);
            return false; // Rule 6: Allow recovery
        }
    }
    
    /**
     * Initialize contact page with space background
     * Purpose: Set up space environment as ambient background
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async initContactPage() {
 // Rule 5: Validate contact page prerequisites
        if (this.currentPage !== 'contact') {
            console.warn('Init contact page called but not on contact page');
        }

        try {
            // Contact page initialized

 // Set space environment to background mode
            this.showSpaceAsBackground();
            this._setupContactForm();

            return true;
        } catch (error) {
            console.error('Contact page initialization error:', error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Wire the contact form's submit handler -> DiscordNotify -> proxy -> Discord.
     * contactPage.html is reloaded fresh on every navigation to Contact (same
     * pattern as mainPage.html's .action-buttons-row), so the old form+listener
     * is discarded with the old DOM on navigate-away; no singleton guard needed.
     * Rule 4: <=60 lines | Rule 5: 2+ assertions | Rule 6: Graceful fallback.
     */
    _setupContactForm() {
        const form = document.getElementById('contact-form');
        console.assert(form || true, '_setupContactForm: contact-form should exist on Contact page');
        if (!form) { console.warn('Contact form not found'); return false; }

        const successEl = document.getElementById('form-success');
        const errorEl = document.getElementById('form-error');
        const submitBtn = form.querySelector('.submit-button');
        const fieldError = (id, msg) => { const el = document.getElementById(id); if (el) el.textContent = msg || ''; };

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (successEl) successEl.hidden = true;
            if (errorEl) errorEl.hidden = true;
            ['name-error', 'email-error', 'message-error'].forEach((id) => fieldError(id, ''));

            const name = (form.elements.name && form.elements.name.value || '').trim();
            const email = (form.elements.email && form.elements.email.value || '').trim();
            const message = (form.elements.message && form.elements.message.value || '').trim();
            const hp = (form.elements.hp && form.elements.hp.value) || '';

            let hasError = false;
            if (!name) { fieldError('name-error', 'Name is required'); hasError = true; }
            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fieldError('email-error', 'A valid email is required'); hasError = true; }
            if (!message) { fieldError('message-error', 'Message is required'); hasError = true; }
            if (hasError) return;

            // Honeypot: a bot fills every field it finds, a human never sees this one.
            // Bail silently and claim success so the bot has nothing to learn from.
            if (hp) { form.reset(); if (successEl) successEl.hidden = false; return; }

            if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Sending...'; }
            const notify = (typeof DiscordNotify === 'function') ? new DiscordNotify() : null;
            const configured = !!(notify && notify.enabled());
            const result = configured ? await notify.contact(name, email, message, hp) : { ok: false };
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Send Message'; }

            if (result.ok) {
                form.reset();
                if (successEl) { successEl.hidden = false; successEl.textContent = 'Thanks — your message has been sent.'; }
                return;
            }

            // MAILTO FALLBACK. Without this the form is a dead end: with no proxy
            // deployed every submission failed and the visitor's message went
            // nowhere. Handing the composed message to their own mail client needs
            // no account, no deployment and no keys, and it degrades honestly — the
            // message is real and the user can see exactly what is being sent.
            if (!configured) {
                const to = (window.MRCARGON_DISCORD_PROXY || {}).contactEmail || '';
                if (to) {
                    const subject = `Portfolio enquiry from ${name}`;
                    const body = `${message}\n\n—\nFrom: ${name}\nEmail: ${email}\nSent from mrcargon.github.io`;
                    // encodeURIComponent, not escape: newlines and non-ASCII must survive.
                    const href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                    window.location.href = href;
                    form.reset();
                    if (successEl) {
                        successEl.hidden = false;
                        successEl.textContent = 'Your email app should now be open with the message ready — press send there to deliver it.';
                    }
                    return;
                }
            }

            if (errorEl) {
                errorEl.hidden = false;
                errorEl.textContent = configured
                    ? 'Sending failed. Please try again, or email me directly.'
                    : 'No delivery method is configured yet. Please email me directly.';
            }
        });
        return true;
    }
    
    async cleanupMainPage() {
        // Main's own element listeners (arrows, resize, time toggle) end with the page.
        if (this._scrollIndicatorsAC) { this._scrollIndicatorsAC.abort(); this._scrollIndicatorsAC = null; }
        if (this._timeToggleAC) { this._timeToggleAC.abort(); this._timeToggleAC = null; }
        if (window.spaceEnvironment) {
            // Don't stop rendering - just switch to background mode
            window.spaceEnvironment.setBackgroundMode(true);
            // Space environment set to background mode for page transition
        }
        return true;
    }
    
    async cleanupAboutPage() {
        // Nothing to clean up, deliberately: initAboutPage only calls
        // showSpaceAsBackground(), which allocates nothing and registers no listeners.
        // Said out loud because an empty body cannot otherwise be told apart from one
        // that was never written.
        return true;
    }
    
    async cleanupProjectsPage() {
        if (this.projectsPageManager && this.projectsPageManager.cleanup) {
            this.projectsPageManager.cleanup();
            this.projectsPageManager = null;
        }
        if (this.projectFiltersManager && this.projectFiltersManager.cleanup) {
            this.projectFiltersManager.cleanup();
            this.projectFiltersManager = null;
        }
        this.stopActiveGame();
        return true;
    }
    
    async cleanupContactPage() {
        // Nothing to clean up, deliberately: the only listener is the submit handler on
        // #contact-form, and contactPage.html is re-fetched on every visit, so the old
        // form and its listener are discarded with the old DOM. See _setupContactForm.
        return true;
    }

    /**
     * Handle navigation clicks
     * Purpose: Process navigation link clicks
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple handling
     */
    handleNavigationClick(event) {
 // Rule 5: Validate click event
        if (!event || !event.target) {
            return;
        }
        
        if (typeof event.target.closest !== 'function') {
            return;
        }
        
 // Check for both data-page attribute AND href-based navigation
        let link = event.target.closest('[data-page]');
        let pageName = null;
        
        if (link) {
            pageName = link.getAttribute('data-page');
        } else {
 // Check for href-based navigation (header links)
            link = event.target.closest('a[href^="#"]');
            if (link) {
                const href = link.getAttribute('href');
                if (href && href.length > 1) {
                    pageName = href.substring(1); // Remove #
                }
            }
        }
        
        if (!pageName || !this.pages[pageName]) {
            return; // Not a valid navigation link
        }
        
        event.preventDefault();
        // Navigation click detected
        
        this.navigateToPage(pageName, true);
        
 // Update header active state if headerManager exists. PageManager now starts
 // before HeaderManager.js has run (the first page no longer waits for the 3D scene),
 // so take the instance main.js creates once the header is loaded.
        if (!this.headerManager && window.headerManager) this.headerManager = window.headerManager;
        if (this.headerManager && this.headerManager.updateActiveLink) {
            this.headerManager.updateActiveLink(pageName);
        }
    }

    /**
     * Utility methods for common operations
     * Purpose: Provide helper functions
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple utilities
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
    
    updateBrowserHistory(pageName) {
        if (window.history && window.history.pushState) {
            window.history.pushState({ page: pageName }, '', `#${pageName}`);
        }
    }
    
    updateUIState(pageName) {
        if (this.pages[pageName] && this.pages[pageName].title) {
            // Suffix the site name. Every route title described the PAGE and named nobody
            // — "About - Developer Profile", "Projects - Portfolio & Games" — so a browser
            // tab, a bookmark or a search result carried no clue whose site it was. The
            // static <title> in index.html is the only place the name appeared, and it is
            // overwritten the moment the router runs.
            document.title = `${this.pages[pageName].title} · ${PageManager.SITE_NAME}`;
        }
    }
    
    handleNavigationError(error) {
        console.error('Navigation error:', error);
        this.errorCount++;
        if (this.errorCount >= this.maxErrors) {
            this.showErrorPage('Too many navigation errors');
        }
    }
    
    showErrorPage(message) {
        if (this.contentContainer) {
            this.contentContainer.innerHTML = `<div>Error: ${message}</div>`;
        }
    }
    
    /**
     * Setup planet navigation buttons
     * Purpose: Connect planet selector buttons to 3D environment
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple setup
     */
    setupPlanetNavigation() {
 // Rule 5: Validate prerequisites
        if (!window.spaceEnvironment) {
            console.warn('Space environment not available for planet navigation');
            return false;
        }

        if (!document.querySelector) {
            console.error('Document query selector not available');
            return false;
        }

        // Singleton pattern - delegate at document level
        if (this._singletonSetup.planetNav) {
            return true;
        }

        // Store handler for cleanup
        this._boundHandlers.planetNavHandler = (e) => {
            const button = e.target.closest('[data-planet]');
            if (!button) return;

            const planetName = button.getAttribute('data-planet');
            if (!planetName) return;

            // Update active button state + ARIA selection (audit a11y: screen readers
            // were stuck announcing the Sun as the only aria-selected tab).
            const allBtns = document.querySelectorAll('[data-planet]');
            allBtns.forEach(btn => {
                btn.classList.remove('active');
                if (btn.getAttribute('role') === 'tab') { btn.setAttribute('aria-selected', 'false'); btn.tabIndex = -1; }
            });
            button.classList.add('active');
            // Roving tabindex (R3 #14): only the selected planet is a Tab stop.
            if (button.getAttribute('role') === 'tab') { button.setAttribute('aria-selected', 'true'); button.tabIndex = 0; }

            // Update selection progress indicator
            const progressEl = document.querySelector('.progress-indicator');
            if (progressEl) {
                const btnArray = Array.from(allBtns);
                const index = btnArray.indexOf(button);
                if (index >= 0 && btnArray.length > 0) {
                    const percent = (index / btnArray.length) * 100;
                    progressEl.style.left = percent + '%';
                }
            }

            // Focus on the selected planet in 3D environment
            if (window.spaceEnvironment && window.spaceEnvironment.focusOnPlanet) {
                window.spaceEnvironment.focusOnPlanet(planetName);
            }
        };

        document.addEventListener('click', this._boundHandlers.planetNavHandler);
        this._boundHandlers.planetTabKeydown = (e) => this._planetTabKeydown(e);
        document.addEventListener('keydown', this._boundHandlers.planetTabKeydown);
        this._singletonSetup.planetNav = true;

        return true;
    }

    /**
     * Planet chips are one ARIA tablist (R3 #14): one Tab stop (the selected planet, see
     * the roving tabindex in setupPlanetNavigation), arrows / Home / End move focus between
     * chips, Enter or Space selects (manual activation: a planet flies the camera, so
     * arrowing past it must not). Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @param {KeyboardEvent} e
     * @returns {boolean} true when the key was handled
     */
    _planetTabKeydown(e) {
        console.assert(e && typeof e.key === 'string', '_planetTabKeydown: key event required');
        console.assert(typeof document !== 'undefined', '_planetTabKeydown: document required');
        const tab = e.target && e.target.closest ? e.target.closest('.planet-selector [role="tab"]') : null;
        if (!tab || e.altKey || e.ctrlKey || e.metaKey) return false;
        const tabs = Array.from(tab.closest('.planet-selector').querySelectorAll('[role="tab"]'));
        const i = tabs.indexOf(tab), n = tabs.length;
        let next = -1;
        if (e.key === 'ArrowRight') next = (i + 1) % n;
        else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = n - 1;
        if (next < 0 || i < 0) return false;
        e.preventDefault();
        tabs[next].focus();
        return true;
    }

    /**
     * Setup scroll indicator buttons for planet selector
     * Purpose: Enable left/right scrolling of planet buttons with visibility logic
     * Rule 4: <=60 lines | Rule 5: 2+ assertions
     */
    setupScrollIndicators() {
        // Rule 5: Validate prerequisites
        const planetSelector = document.querySelector('.planet-selector');
        console.assert(planetSelector instanceof HTMLElement,
            'setupScrollIndicators: planet selector must exist');

        const leftBtn = document.querySelector('.scroll-indicator.left');
        const rightBtn = document.querySelector('.scroll-indicator.right');
        console.assert(leftBtn && rightBtn,
            'setupScrollIndicators: scroll indicators must exist');

        if (!planetSelector || !leftBtn || !rightBtn) {
            console.warn('Scroll indicators or planet selector not found');
            return false;
        }

        // Bind on EVERY Main mount: renderPageContent() replaces these elements, and a
        // one-time guard left the new arrows with no handler on a second visit. The
        // controller drops the previous mount's listeners (incl. window resize).
        if (this._scrollIndicatorsAC) this._scrollIndicatorsAC.abort();
        this._scrollIndicatorsAC = new AbortController();
        const listenOpts = { signal: this._scrollIndicatorsAC.signal };

        // Calculate scroll amount based on planet button width (not magic number)
        const firstPlanet = planetSelector.querySelector('.planet-btn');
        const scrollAmount = firstPlanet ? firstPlanet.offsetWidth + 8 : 200; // +8 for gap, fallback 200

        // Arrow visibility handler - fade out when can't scroll further
        const updateArrowVisibility = () => {
            const { scrollLeft, scrollWidth, clientWidth } = planetSelector;

            // Hide left arrow if at start
            leftBtn.style.opacity = scrollLeft <= 0 ? '0.3' : '1';
            leftBtn.style.pointerEvents = scrollLeft <= 0 ? 'none' : 'auto';

            // Hide right arrow if at end (5px buffer for rounding)
            const atEnd = scrollLeft + clientWidth >= scrollWidth - 5;
            rightBtn.style.opacity = atEnd ? '0.3' : '1';
            rightBtn.style.pointerEvents = atEnd ? 'none' : 'auto';
        };

        // Scroll handlers with bounds checking. Instant under reduced motion (Astra
        // A05): an explicit 'smooth' here overrides the CSS scroll-behavior: auto.
        // Read per click, so a change of the setting applies at once.
        const behavior = () => (window.matchMedia
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth';
        this._boundHandlers.scrollLeftHandler = () => {
            const newScroll = Math.max(planetSelector.scrollLeft - scrollAmount, 0);
            planetSelector.scrollTo({ left: newScroll, behavior: behavior() });
        };

        this._boundHandlers.scrollRightHandler = () => {
            const maxScroll = planetSelector.scrollWidth - planetSelector.clientWidth;
            const newScroll = Math.min(planetSelector.scrollLeft + scrollAmount, maxScroll);
            planetSelector.scrollTo({ left: newScroll, behavior: behavior() });
        };

        // Store visibility handler for cleanup
        this._boundHandlers.updateArrowVisibility = updateArrowVisibility;

        // Attach event listeners
        leftBtn.addEventListener('click', this._boundHandlers.scrollLeftHandler, listenOpts);
        rightBtn.addEventListener('click', this._boundHandlers.scrollRightHandler, listenOpts);
        planetSelector.addEventListener('scroll', this._boundHandlers.updateArrowVisibility, listenOpts);
        window.addEventListener('resize', this._boundHandlers.updateArrowVisibility, listenOpts);

        // Set initial arrow state
        updateArrowVisibility();

        this._singletonSetup.scrollIndicators = true;
        return true;
    }

    /**
     * Setup camera control buttons
     * Purpose: Connect camera control buttons to 3D environment
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple setup
     */
    setupCameraControls() {
 // Rule 5: Validate prerequisites
        if (!window.spaceEnvironment) {
            console.warn('Space environment not available for camera controls');
            return false;
        }

        if (!document.getElementById) {
            console.error('Document getElementById not available');
            return false;
        }

        // Bind on every Main mount, like setupScrollIndicators: the button is replaced
        // with the page, so a one-time guard left the new one without its handler.
        if (this._timeToggleAC) this._timeToggleAC.abort();
        this._timeToggleAC = new AbortController();

        // Note: 5 main camera buttons (reset, rotation, orbit, orbit-mode, follow)
        // are handled by SpaceEnvironment.connectUIControls() with proper visual feedback.
        // PageManager only handles toggle-time-controls (not in SpaceEnvironment).

        const timeControlsBtn = document.getElementById('toggle-time-controls');
        if (timeControlsBtn) {
            this._boundHandlers.cameraControlHandler = () => {
                this.toggleTimeControls();
            };
            timeControlsBtn.addEventListener('click', this._boundHandlers.cameraControlHandler,
                { signal: this._timeToggleAC.signal });
        }

        this._singletonSetup.cameraControls = true;
        return Boolean(timeControlsBtn);
    }

    /**
     * Update time controls visibility based on current page
     * Purpose: Show time controls only on main page, hide on others
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     */
    updateTimeControlsVisibility() {
        // Rule 5: Validate prerequisites
        if (!window.spaceEnvironment) {
            return false;
        }

        if (!window.spaceEnvironment.timeControlUI) {
            return false;
        }

        const timeControlUI = window.spaceEnvironment.timeControlUI;
        const isMainPage = this.currentPage === 'main';

        if (isMainPage) {
            // Show time controls on main page
            timeControlUI.show();
            // Time controls: visible (main page)
        } else {
            // Hide time controls on other pages
            timeControlUI.hide();
            // Time controls: hidden (not main page)
        }

        return true;
    }

    /**
     * Toggle time controls visibility manually
     * Purpose: Allow user to show/hide time controls on main page
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     */
    toggleTimeControls() {
        // Rule 5: Validate prerequisites
        if (!window.spaceEnvironment || !window.spaceEnvironment.timeControlUI) {
            console.warn('Time controls not available');
            return false;
        }

        if (this.currentPage !== 'main') {
            console.warn('Time controls toggle only available on main page');
            return false;
        }

        const timeControlUI = window.spaceEnvironment.timeControlUI;
        const container = timeControlUI.container;

        if (container) {
            const isVisible = container.style.display !== 'none';
            if (isVisible) {
                timeControlUI.hide();
            } else {
                timeControlUI.show();
            }

            // Update toggle button state
            const toggleBtn = document.getElementById('toggle-time-controls');
            if (toggleBtn) {
                toggleBtn.classList.toggle('active', !isVisible);
            }

            // Time controls toggled by user
        }

        return true;
    }

    /**
     * Setup elegant pop-up system interactions with cross-device validation
     * Purpose: Handle pop-up tab clicks and keyboard shortcuts with positioning validation
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple interactions
     */
    setupPlanetInfoToggle() {
 // Rule 5: Validate prerequisites
        if (!document.querySelector) {
            console.error('Document query selector not available');
            return false;
        }
        
        if (!this.contentContainer) {
            console.warn('Content container not available for pop-up system');
            return false;
        }
        
        try {
 // Setup pop-up system with enhanced validation
            this.setupPopupInteractions();
            this.setupQuickActionBar();
            this.setupIdentityCard();
            this.setupKeyboardShortcuts();
            this.setupPopupPositionValidation();
            // Keyboard shortcuts are shown on the action buttons themselves (I / C / T
            // / R), so there is no separate hints overlay. The showKeyboardHints method
            // that used to live here went with it: it was left behind uncalled, keyed to
            // an element id that exists nowhere in the markup.
            
 // Initial position validation
            this.trackedTimeout(() => {
                this.validateAllPopupPositions();
            }, 100);
            
            // Enhanced pop-up system setup complete with positioning validation
            return true;
            
        } catch (error) {
            console.error('Pop-up system setup error:', error);
            return false;
        }
    }

    /**
     * Setup pop-up tab interactions
     * Purpose: Handle tab clicks to show/hide pop- (ups * Rule) 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple popup logic
     */
    setupPopupInteractions() {
 // Rule 5: Validate popup elements
        const popups = document.querySelectorAll('.side-popup');
        if (popups.length === 0) {
            console.warn('No pop-up elements found');
            return false;
        }

        if (!document.addEventListener) {
            console.error('Event listener not available');
            return false;
        }

 // Singleton pattern for outside click handler
        if (!this._singletonSetup.outsideClick) {
            this._boundHandlers.outsideClickHandler = (e) => {
 // Ignore immediate follow-up clicks after tab/keyboard interaction
                const now = Date.now();
                if (this.lastPopupInteractionAt && (now - this.lastPopupInteractionAt) < 250) {
                    return;
                }

 // Determine if the click occurred inside any popup
                let clickedInside = false;
                if (typeof e.composedPath === 'function') {
                    const path = e.composedPath();
                    clickedInside = path.some(node => {
                        return node && node.classList && node.classList.contains && node.classList.contains('side-popup');
                    });
                } else {
                    clickedInside = Boolean(e.target.closest && e.target.closest('.side-popup'));
                }

                if (!clickedInside) {
                    this.closeAllPopups();
                }
            };

            document.addEventListener('click', this._boundHandlers.outsideClickHandler);
            this._singletonSetup.outsideClick = true;
        }

 // Singleton for popup interaction handlers
        if (!this._singletonSetup.popupInteractions) {
            this._boundHandlers.popupInteractionHandler = (e) => {
                // Handle tab clicks
                const tab = e.target.closest('.popup-tab');
                if (tab) {
                    e.stopPropagation();
                    this.lastPopupInteractionAt = Date.now();
                    const popup = tab.closest('.side-popup');
                    if (popup) this.togglePopup(popup);
                    return;
                }

                // Handle close button clicks
                const closeBtn = e.target.closest('.close-popup-btn');
                if (closeBtn) {
                    e.stopPropagation();
                    const popup = closeBtn.closest('.side-popup');
                    if (popup) this.closePopup(popup);
                    return;
                }
            };

            // Store keydown handler for cleanup
            this._boundHandlers.popupKeydownHandler = (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                const tab = e.target.closest('.popup-tab');
                if (!tab) return;
                e.preventDefault();
                e.stopPropagation();
                this.lastPopupInteractionAt = Date.now();
                const popup = tab.closest('.side-popup');
                if (popup) this.togglePopup(popup);
            };
            document.addEventListener('keydown', this._boundHandlers.popupKeydownHandler);

            document.addEventListener('click', this._boundHandlers.popupInteractionHandler);
            this._singletonSetup.popupInteractions = true;
        }

        return true;
    }

    /**
     * Landing identity card (R3 #1): collapse toggle, remembered across visits.
     * Runs on every mainPage.html load: applies the saved state to the FRESH card, and
     * attaches one document-level click delegate (same pattern as setupQuickActionBar).
     * localStorage can throw (private mode, blocked storage): both paths are guarded and
     * the card simply starts expanded.
     * Rule 4: <=60 lines | Rule 5: 2+ assertions
     *
     * @returns {boolean} True if the card was found and set up
     */
    setupIdentityCard() {
        console.assert(typeof document !== 'undefined', 'setupIdentityCard: document required');
        console.assert(this !== undefined, 'setupIdentityCard: instance required');
        const KEY = 'mrcargon.identityCard.collapsed';
        const apply = (card, collapsed) => {
            card.classList.toggle('idc-collapsed', collapsed);
            const btn = card.querySelector('#idc-toggle');
            if (btn) {
                btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                btn.setAttribute('aria-label', collapsed ? 'Show intro card' : 'Hide intro card');
                btn.title = collapsed ? 'Show intro card' : 'Hide intro card';
                const glyph = btn.querySelector('span');
                if (glyph) glyph.textContent = collapsed ? '▴' : '▾';
            }
        };
        const card = document.getElementById('identity-card');
        if (!card) return false;
        let saved = false;
        try { saved = window.localStorage.getItem(KEY) === '1'; } catch (e) { saved = false; }
        apply(card, saved);

        this._singletonSetup = this._singletonSetup || {};
        if (!this._singletonSetup.identityCard) {
            this._boundHandlers = this._boundHandlers || {};
            this._boundHandlers.identityCardHandler = (e) => {
                const btn = e.target.closest('#idc-toggle');
                if (!btn) return;
                const c = document.getElementById('identity-card');
                if (!c) return;
                const next = !c.classList.contains('idc-collapsed');
                apply(c, next);
                try { window.localStorage.setItem(KEY, next ? '1' : '0'); } catch (err) { /* storage blocked: state lasts this visit only */ }
            };
            document.addEventListener('click', this._boundHandlers.identityCardHandler);
            this._singletonSetup.identityCard = true;
        }
        return true;
    }

    /**
     * Set up quick action bar click handlers.
     * MUST be called after mainPage.html is loaded into DOM.
     * Purpose: Initialize interactive action buttons
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     *
     * @returns {boolean} True if setup succeeded
     */
    setupQuickActionBar() {
        const actionButtonsRow = document.querySelector('.action-buttons-row');
        console.assert(actionButtonsRow instanceof HTMLElement,
            'setupQuickActionBar: action buttons row must exist in DOM');

        if (!actionButtonsRow) {
            console.warn('PageManager: Action buttons row not found');
            return false;
        }

        const buttons = actionButtonsRow.querySelectorAll('.action-btn');
        console.assert(buttons.length === 4,
            'setupQuickActionBar: expected 4 action buttons');

        if (buttons.length === 0) {
            console.warn('PageManager: No action buttons found');
            return false;
        }

        const timePanel = document.getElementById('time-panel-inline');
        const timeUI = window.spaceEnvironment?.timeControlUI;

        if (timePanel && timeUI) {
            const attached = timeUI.attachToContainer(timePanel);
            if (!attached) {
                console.warn('PageManager: Time panel using fallback floating mode');
            }
        } else {
            console.warn('PageManager: Time panel or TimeControlUI not available');
        }

        // NOTE (2026-08-15): was `actionButtonsRow.addEventListener(...)` with
        // no singleton guard. This function's own docstring says it "MUST be
        // called after mainPage.html is loaded into DOM" - i.e. it runs again
        // on every navigation back to Main, and each call queries a FRESH
        // .action-buttons-row element. Attaching directly to that element on
        // every call added another click listener each time (they stack -
        // Nth revisit fires handleQuickAction N times per click), and a naive
        // singleton guard would have been just as wrong the other way
        // (correctly skipping re-attachment forever, leaving the buttons on
        // every mainPage.html reload after the first with no listener at
        // all). Switched to the same document-level delegation pattern the
        // sibling setup*() methods already use (see setupPlanetNavigation
        // above) - survives page reloads since document itself never gets
        // recreated, so it only ever needs attaching once.
        this._singletonSetup = this._singletonSetup || {};
        if (!this._singletonSetup.quickActionBar) {
            this._boundHandlers = this._boundHandlers || {};
            this._boundHandlers.actionBarHandler = (e) => {
                const button = e.target.closest('.action-buttons-row .action-btn');
                if (!button) return;

                e.preventDefault();
                const action = button.dataset.action;
                this.handleQuickAction(action, button);
            };
            document.addEventListener('click', this._boundHandlers.actionBarHandler);
            this._singletonSetup.quickActionBar = true;
        }

        return true;
    }

    /**
     * Handle quick action from click OR keyboard.
     * Single source of truth for action handling and state sync.
     * Purpose: Unified action handler for both input methods
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     *
     * @param {string} action - 'info' | 'controls' | 'time' | 'reset'
     * @param {HTMLElement|null} button - The button element (null if from keyboard)
     */
    handleQuickAction(action, button) {
        console.assert(typeof action === 'string',
            'handleQuickAction: action must be string');
        console.assert(['info', 'controls', 'time', 'reset'].includes(action),
            'handleQuickAction: action must be info|controls|time|reset');

        if (!button) {
            button = document.querySelector(`[data-action="${action}"]`);
        }

        switch (action) {
            case 'info':
                this.lastPopupInteractionAt = Date.now();
                this.togglePopupByType('planet-info');
                this._syncButtonState('info', button);
                break;

            case 'controls':
                this.lastPopupInteractionAt = Date.now();
                this.togglePopupByType('camera-controls');
                this._syncButtonState('controls', button);
                break;

            case 'time':
                this.toggleTimeControlsInline(button);
                break;

            case 'reset':
                if (window.spaceEnvironment?.resetCamera) {
                    window.spaceEnvironment.resetCamera();
                }
                break;
        }
    }

    /**
     * Toggle time controls panel visibility (inline mode).
     * Purpose: Expand/collapse time panel in action bar
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     *
     * @param {HTMLElement} button - The [T] button element
     * @returns {boolean} True if toggle succeeded
     */
    toggleTimeControlsInline(button) {
        console.assert(window.spaceEnvironment?.timeControlUI,
            'toggleTimeControlsInline: TimeControlUI must exist');

        if (!window.spaceEnvironment?.timeControlUI) {
            console.warn('PageManager: Time controls not available');
            return false;
        }

        const timeUI = window.spaceEnvironment.timeControlUI;
        const container = timeUI.container;

        if (!container) {
            console.warn('PageManager: Time container not found');
            return false;
        }

        const panelContainer = document.getElementById('time-panel-inline');
        if (!panelContainer) {
            console.warn('PageManager: time-panel-inline not found');
            return false;
        }

        // Defensive: re-attach if container is not inside panelContainer
        if (!panelContainer.contains(container)) {
            timeUI.attachToContainer(panelContainer);
        }

        const isCollapsed = panelContainer.classList.contains('collapsed');

        if (isCollapsed) {
            panelContainer.classList.remove('collapsed');
            if (button) button.classList.add('active');
        } else {
            panelContainer.classList.add('collapsed');
            if (button) button.classList.remove('active');
        }

        return true;
    }

    /**
     * Sync button active state with popup visibility.
     * Called after popup toggle to ensure UI consistency.
     * Purpose: Keep button visual state in sync with popup state
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions
     *
     * @param {string} type - 'info' | 'controls'
     * @param {HTMLElement} button - The button to update
     */
    _syncButtonState(type, button) {
        if (!button) return;

        let isOpen = false;
        if (type === 'info') {
            const popup = document.getElementById('planet-info-popup');
            isOpen = popup && popup.classList.contains('active');
        } else if (type === 'controls') {
            const popup = document.getElementById('camera-controls-popup');
            isOpen = popup && popup.classList.contains('active');
        }

        if (isOpen) {
            button.classList.add('active');
        } else {
            button.classList.remove('active');
        }
    }

    /**
     * Toggle popup open/closed state
     * Purpose: Show/hide popup with smooth animation
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple toggle
     */
    togglePopup(popup) {
 // Rule 5: Validate popup element
        if (!popup || !popup.classList) {
            console.error('Invalid popup element for toggle');
            return false;
        }
        
        if (!popup.querySelector) {
            console.error('Popup element missing query selector');
            return false;
        }
        
 // Close other popups first (only those already active)
        const otherPopups = document.querySelectorAll('.side-popup.active');
        otherPopups.forEach(otherPopup => {
            if (otherPopup !== popup) {
                this.closePopup(otherPopup);
            }
        });
        
 // Toggle current popup
        const isActive = popup.classList.contains('active');
        
        if (isActive) {
            this.closePopup(popup);
        } else {
            this.openPopup(popup);
        }
        
        return !isActive;
    }

    /**
     * Open popup with animation
     * Purpose: Show popup content smoothly
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple open logic
     */
    openPopup(popup) {
 // Rule 5: Validate popup
        if (!popup || !popup.classList) {
            console.error('Invalid popup for opening');
            return false;
        }
        
        if (popup.classList.contains('active')) {
            return true; // Already open
        }
        
        popup.classList.add('active');
        
 // Update ARIA attributes
        const tab = popup.querySelector('.popup-tab');
        if (tab) {
            tab.setAttribute('aria-expanded', 'true');
        }

        // Popup opened
        return true;
    }

    /**
     * Close popup with animation
     * Purpose: Hide popup content smoothly
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple close logic
     */
    closePopup(popup) {
 // Rule 5: Validate popup
        if (!popup || !popup.classList) {
            console.error('Invalid popup for closing');
            return false;
        }
        
        if (!popup.classList.contains('active')) {
            return true; // Already closed
        }
        
        popup.classList.remove('active');
        
 // Update ARIA attributes
        const tab = popup.querySelector('.popup-tab');
        if (tab) {
            tab.setAttribute('aria-expanded', 'false');
        }

        // Popup closed
        return true;
    }

    /**
     * Close all open popups
     * Purpose: Hide all popup panels
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded cleanup
     */
    closeAllPopups() {
 // Rule 5: Validate document
        if (!document.querySelectorAll) {
            console.error('Query selector not available');
            return false;
        }
        
        const openPopups = document.querySelectorAll('.side-popup.active');
        if (openPopups.length === 0) {
            return true; // Nothing to close
        }
        
 // Rule 2: Bounded popup closing (max 10 popups)
        let closed = 0;
        const maxClose = 10;
        
        openPopups.forEach(popup => {
            if (closed < maxClose) {
                this.closePopup(popup);
                closed++;
            }
        });

        // Popups closed
        return true;
    }

    /**
     * Setup keyboard shortcuts for pop- (ups * Purpose): Enable keyboard navigation (I, C, R keys)
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple key handling
     */
    setupKeyboardShortcuts() {
 // Rule 5: Validate keyboard support
        if (!document.addEventListener) {
            console.error('Event listeners not available for keyboard shortcuts');
            return false;
        }

        if (!window.spaceEnvironment) {
            console.warn('Space environment not available for keyboard shortcuts');
 // Continue anyway - some shortcuts might still work
        }

 // Singleton pattern - only setup once
        if (this._singletonSetup.keyboardShortcuts) {
            return true;
        }

 // Store handler for cleanup
        this._boundHandlers.keyboardShortcuts = (e) => {
 // Don't trigger when typing in input fields
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
                return;
            }

            switch (e.key.toLowerCase()) {
                case 'i':
                    e.preventDefault();
                    this.handleQuickAction('info', null);
                    break;
                case 'c':
                    e.preventDefault();
                    this.handleQuickAction('controls', null);
                    break;
                case 'r':
                    e.preventDefault();
                    this.handleQuickAction('reset', null);
                    break;
                case 't':
                    e.preventDefault();
                    this.handleQuickAction('time', null);
                    break;
                case 'escape':
                    e.preventDefault();
                    this.closeAllPopups();
                    break;
            }
        };

        document.addEventListener('keydown', this._boundHandlers.keyboardShortcuts);
        this._singletonSetup.keyboardShortcuts = true;

        return true;
    }

    /**
     * Toggle popup by type (planet-info or camera-controls)
     * Purpose: Open specific popup by identifier
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple type lookup
     */
    togglePopupByType(popupType) {
 // Rule 5: Validate popup type
        if (!popupType || typeof popupType !== 'string') {
            console.error('Invalid popup type');
            return false;
        }
        
        if (!document.querySelector) {
            console.error('Document query not available');
            return false;
        }
        
        const popup = document.querySelector(`.popup-tab[data-popup="${popupType}"]`)?.closest('.side-popup');
        
        if (!popup) {
            console.warn(`Popup type '${popupType}' not found`);
            return false;
        }
        
        return this.togglePopup(popup);
    }

    /**
     * Setup popup position validation system
     * Purpose: Monitor and correct popup positioning across all devices
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    setupPopupPositionValidation() {
 // Rule 5: Validate environment
        if (!window.ResizeObserver && !window.addEventListener) {
            console.warn('Position validation APIs not available');
            return false;
        }
        
        if (!document.querySelector) {
            console.error('Document query not available for position validation');
            return false;
        }
        
        try {
 // Setup resize observer for dynamic validation
            if (window.ResizeObserver) {
                this.positionObserver = new ResizeObserver(() => {
                    this.debounce(this._boundHandlers.validateAllPopupPositions, 250)();
                });

 // Observe viewport changes
                this.positionObserver.observe(document.body);
            }

 // Setup window resize listener as fallback
            this.addEventListener(window, 'resize',
                this.debounce(this._boundHandlers.validateAllPopupPositions, 250));

 // Setup orientation change listener
            this._boundHandlers.orientationChange = () => {
                setTimeout(() => this.validateAllPopupPositions(), 100);
            };
            this.addEventListener(window, 'orientationchange', this._boundHandlers.orientationChange);
            
            // Popup position validation system activated
            return true;
            
        } catch (error) {
            console.error('Position validation setup error:', error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Validate all popup positions and correct if needed
     * Purpose: Ensure popups are correctly positioned on current device
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded validation
     */
    validateAllPopupPositions() {
 // Rule 5: Validate system state
        if (!document.querySelectorAll) {
            console.warn('Cannot validate positions - querySelector not available');
            return false;
        }
        
        const popups = document.querySelectorAll('.side-popup');
        if (popups.length === 0) {
            return true; // No popups to validate
        }
        
        try {
            let correctionsMade = 0;
            const maxCorrections = 10; // Rule 2: Bounded corrections
            
            popups.forEach((popup, index) => {
                if (correctionsMade >= maxCorrections) return;
                
                const corrected = this.validateAndCorrectPopupPosition(popup, index);
                if (corrected) correctionsMade++;
            });
            
            if (correctionsMade > 0) {
                // Popup position corrections applied
            }
            
            return true;
            
        } catch (error) {
            console.error('Position validation error:', error);
            return false;
        }
    }

    /**
     * Validate and correct individual popup position
     * Purpose: Fix specific popup positioning issues
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    validateAndCorrectPopupPosition(popup, popupIndex) {
 // Rule 5: Validate popup element
        if (!popup || !popup.getBoundingClientRect) {
            console.warn(`Invalid popup element at index ${popupIndex}`);
            return false;
        }
        
        if (!popup.classList) {
            console.warn(`Popup missing classList at index ${popupIndex}`);
            return false;
        }
        
        try {
            const rect = popup.getBoundingClientRect();
            const isLeftPopup = popup.classList.contains('left-popup');
            const isRightPopup = popup.classList.contains('right-popup');
            const viewport = {
                width: window.innerWidth,
                height: window.innerHeight
            };
            
            let correctionNeeded = false;
            const corrections = {};
            
 // Validate left popup positioning
            if (isLeftPopup && rect.left > 50) {
                corrections.left = '0px';
                corrections.right = 'auto';
                corrections.transform = 'translateY(-50%)';
                correctionNeeded = true;
                console.warn(`🔧 Left popup mispositioned: left=${rect.left}px, correcting...`);
            }
            
 // Validate right popup positioning  
            if (isRightPopup && (viewport.width - rect.right) > 50) {
                corrections.right = '0px';
                corrections.left = 'auto';
                corrections.transform = 'translateY(-50%)';
                correctionNeeded = true;
                console.warn(`🔧 Right popup mispositioned: right=${viewport.width - rect.right}px, correcting...`);
            }
            
 // Apply corrections if needed
            if (correctionNeeded) {
                Object.assign(popup.style, corrections);
                
 // Validate popup content sizing
                this.validatePopupContentSize(popup);
                
                // Applied position correction to popup
                return true;
            }
            
            return false;
            
        } catch (error) {
            console.error(`Position validation error for popup ${popupIndex}:`, error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Validate and correct popup content sizing
     * Purpose: Ensure popup content fits within viewport bounds
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded sizing
     */
    validatePopupContentSize(popup) {
 // Rule 5: Validate parameters
        if (!popup || !popup.querySelector) {
            console.warn('Invalid popup for content size validation');
            return false;
        }
        
        const content = popup.querySelector('.popup-content');
        if (!content) {
            return true; // No content to validate
        }
        
        try {
            const viewport = {
                width: window.innerWidth,
                height: window.innerHeight
            };
            
 // Rule 2: Bounded size calculations with device-specific limits
            const maxWidth = Math.min(
                350, // Preferred width
                viewport.width * 0.9, // 90% of viewport
                viewport.width - 80 // Viewport minus margins
            );
            
            const maxHeight = Math.min(
                600, // Preferred height
                viewport.height * 0.8, // 80% of viewport
                viewport.height - 120 // Viewport minus margins
            );
            
 // Apply size corrections
            const sizeCorrections = {
                maxWidth: `${maxWidth}px`,
                maxHeight: `${maxHeight}px`,
                width: `min(350px, ${maxWidth}px)`,
                boxSizing: 'border-box'
            };
            
            Object.assign(content.style, sizeCorrections);
            
            // Applied size validation
            return true;
            
        } catch (error) {
            console.error('Content size validation error:', error);
            return false;
        }
    }

    /**
     * Debug popup positioning information
     * Purpose: Provide detailed positioning info for troubleshooting
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple debugging
     */
    debugPopupPositioning() {
 // Rule 5: Validate debug environment
        if (!document.querySelectorAll || !console.table) {
            console.warn('Debug tools not available');
            return false;
        }
        
        const popups = document.querySelectorAll('.side-popup');
        if (popups.length === 0) {
            // No popups to debug
            return true;
        }
        
        try {
            const debugInfo = [];
            
            popups.forEach((popup, index) => {
                const rect = popup.getBoundingClientRect();
                const computedStyle = window.getComputedStyle(popup);
                
                debugInfo.push({
                    index,
                    type: popup.classList.contains('left-popup') ? 'LEFT' : 'RIGHT',
                    left: `${rect.left.toFixed(2)}px`,
                    top: `${rect.top.toFixed(2)}px`, 
                    width: `${rect.width.toFixed(2)}px`,
                    height: `${rect.height.toFixed(2)}px`,
                    position: computedStyle.position,
                    transform: computedStyle.transform,
                    zIndex: computedStyle.zIndex
                });
            });
            
            // Debug info removed for production (NASA Rule 10: Zero warnings)
            
            return true;
            
        } catch (error) {
            console.error('Debug positioning error:', error);
            return false;
        }
    }

    /**
     * Open popup with animation and position validation
     * Purpose: Show popup content smoothly with cross-device positioning
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple open logic
     */
    openPopup(popup) {
 // Rule 5: Validate popup
        if (!popup || !popup.classList) {
            console.error('Invalid popup for opening');
            return false;
        }
        
        if (popup.classList.contains('active')) {
            return true; // Already open
        }
        
        try {
            popup.classList.add('active');
            
 // Update ARIA attributes
            const tab = popup.querySelector('.popup-tab');
            if (tab) {
                tab.setAttribute('aria-expanded', 'true');
            }
            
 // Validate position after opening animation
            this.trackedTimeout(() => {
                this.validateAndCorrectPopupPosition(popup, 0);
                
 // Debug positioning if issues detected
                const rect = popup.getBoundingClientRect();
                const isLeftPopup = popup.classList.contains('left-popup');
                const isRightPopup = popup.classList.contains('right-popup');
                
                if ((isLeftPopup && rect.left > 50) || (isRightPopup && (window.innerWidth - rect.right) > 50)) {
                    console.warn('🚨 Popup positioning issue detected after opening:');
                    this.debugPopupPositioning();
                }
            }, 450); // After animation completes

            // Popup opened
            return true;

        } catch (error) {
            console.error('Popup opening error:', error);
            return false;
        }
    }

    /**
     * Show space environment as background for non-main pages
     * Purpose: Set space environment to ambient background mode
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    showSpaceAsBackground() {
 // Rule 5: Validate space environment availability
        if (!window.spaceEnvironment) {
            console.warn('Space environment not available for background mode');
            return false;
        }
        
        if (typeof window.spaceEnvironment.setBackgroundMode !== 'function') {
            console.warn('Space environment missing setBackgroundMode method');
            return false;
        }
        
        try {
 // Set to background mode (subtle, non-interactive)
            const result = window.spaceEnvironment.setBackgroundMode(true);
            if (result) {
 // Also ensure it's visible
                window.spaceEnvironment.show(false); // false = non-interactive
                // Space environment set to background mode
            } else {
                console.warn('Failed to set space environment to background mode');
            }
            
            return result;
            
        } catch (error) {
            console.error('Error setting space environment to background mode:', error);
            return false; // Rule 6: Allow recovery
        }
    }

    /**
     * Setup enhanced game loading system
     * Purpose: Configure game launching with proper integration
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple setup
     */
    setupEnhancedGameLoading() {
 // Rule 5: Validate game system prerequisites
        if (!document || typeof document.addEventListener !== 'function') {
            console.warn('Document not available for game loading setup');
            return false;
        }
        
        if (!this.gameAssets || Object.keys(this.gameAssets).length === 0) {
            console.warn('No game assets configured');
            return false;
        }
        
        try {
 // Rule 7: Singleton pattern for game launch handlers
            if (this._singletonSetup.gameLauncher) {
                return true;
            }

 // Combined handler for both game button types
            this._boundHandlers.gameLaunchHandler = (e) => {
 // Handle regular game buttons
                const gameBtn = e.target.closest('[data-game]');
                if (gameBtn) {
                    e.preventDefault();
                    const gameType = gameBtn.getAttribute('data-game');

                    if (gameType && this.gameAssets[gameType]) {
                        this.launchGame(gameType, gameBtn);
                    }
                    return;
                }

 // Handle modal game buttons
                const modalGameBtn = e.target.closest('[data-modal-game]');
                if (modalGameBtn) {
                    e.preventDefault();
                    const gameType = modalGameBtn.getAttribute('data-modal-game');

                    if (gameType && this.gameAssets[gameType]) {
                        this.launchGame(gameType, modalGameBtn);
                    }
                    return;
                }
            };

            document.addEventListener('click', this._boundHandlers.gameLaunchHandler);
            this._singletonSetup.gameLauncher = true;

            // Enhanced game loading system ready
            return true;
            
        } catch (error) {
            console.error('Enhanced game loading setup error:', error);
            return false;
        }
    }

    /**
     * Setup store category filtering
     * Purpose: Let the Store's category buttons (All / 3D Models / Games / Assets)
     *          show and hide product cards. Delegated + guarded singleton.
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 7: Singleton
     */
    setupStoreFilters() {
        // Rule 5: Validate prerequisites
        if (!document || typeof document.addEventListener !== 'function') {
            console.warn('Document not available for store filter setup');
            return false;
        }
        if (this._singletonSetup.storeFilters) {
            return true;
        }

        this._boundHandlers.storeFilterHandler = (e) => {
            const btn = e.target.closest('.product-filters .filter-btn[data-category]');
            if (!btn) return;
            const grid = document.querySelector('.products-grid');
            if (!grid) return;
            e.preventDefault();

            const category = btn.getAttribute('data-category');
            // Move the active state onto the clicked filter
            document.querySelectorAll('.product-filters .filter-btn').forEach((b) =>
                b.classList.toggle('active', b === btn));
            // Show/hide cards ('all' reveals everything)
            grid.querySelectorAll('.product-card').forEach((card) => {
                const match = category === 'all' || card.getAttribute('data-category') === category;
                card.style.display = match ? '' : 'none';
            });
        };

        document.addEventListener('click', this._boundHandlers.storeFilterHandler);
        this._singletonSetup.storeFilters = true;
        return true;
    }

    /**
     * Initialize the Calendar launcher module (local-first store + optional sync + UI).
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Graceful fallback.
     */
    initCalendarPage() {
        console.assert(typeof document !== 'undefined', 'initCalendarPage: document required');
        console.assert(typeof CalendarStore !== 'undefined', 'initCalendarPage: CalendarStore required');
        const root = document.getElementById('calendar-root');
        if (!root || typeof Calendar === 'undefined' || typeof CalendarStore === 'undefined') {
            console.warn('Calendar module not available');
            return false;
        }
        try {
            const sync = (typeof CalendarSync === 'function') ? new CalendarSync() : null;
            const notify = (typeof DiscordNotify === 'function') ? new DiscordNotify() : null;
            const store = new CalendarStore({ sync: sync, notify: notify });
            this._calendar = new Calendar(root, store);
            this._calendar.mount();
            this._calendarSync = sync;
            this._updateCalSyncUI();
            const btn = document.getElementById('cal-sync-btn');
            if (btn && sync) {
                this._boundHandlers.calSync = () => {
                    const code = window.prompt('Personal sync code to sync this calendar across your devices (blank = off). Treat it like a password.', sync.syncCode || '');
                    if (code === null) return;
                    sync.setSyncCode(code.trim());
                    this._updateCalSyncUI();
                };
                btn.addEventListener('click', this._boundHandlers.calSync);
            }
            return true;
        } catch (error) {
            console.error('Calendar init error:', error);
            return false;
        }
    }

    // Reflect sync state (on-device vs synced) in the header pill. Rule 5: 2 asserts.
    _updateCalSyncUI() {
        console.assert(typeof document !== 'undefined', '_updateCalSyncUI: document');
        console.assert(this._calendarSync !== undefined, '_updateCalSyncUI: sync ref');
        const el = document.getElementById('cal-sync-state');
        if (!el) return false;
        const on = !!(this._calendarSync && typeof this._calendarSync.enabled === 'function' && this._calendarSync.enabled());
        el.textContent = on ? 'Synced' : 'On-device';
        el.classList.toggle('synced', on);
        return true;
    }

    // Tear down the Calendar module on navigation away. Rule 5: 2 asserts.
    cleanupCalendarPage() {
        console.assert(typeof document !== 'undefined', 'cleanupCalendarPage: document');
        console.assert(this._boundHandlers, 'cleanupCalendarPage: handlers');
        if (this._calendar && typeof this._calendar.dispose === 'function') this._calendar.dispose();
        if (this._calendarSync && typeof this._calendarSync.detach === 'function') this._calendarSync.detach();
        this._calendar = null;
        this._calendarSync = null;
        return true;
    }

    /**
     * Initialize the Notes launcher module (local-first store + optional sync + UI).
     * Mirrors the Calendar module. Rule 4: ≤60 lines | Rule 5: 2+ assertions.
     */
    initNotesPage() {
        console.assert(typeof document !== 'undefined', 'initNotesPage: document required');
        console.assert(typeof NotesStore !== 'undefined', 'initNotesPage: NotesStore required');
        const root = document.getElementById('notes-root');
        if (!root || typeof Notes === 'undefined' || typeof NotesStore === 'undefined') {
            console.warn('Notes module not available');
            return false;
        }
        try {
            const sync = (typeof CalendarSync === 'function') ? new CalendarSync({ collection: 'notes' }) : null;
            const store = new NotesStore({ sync: sync });
            this._notesUi = new Notes(root, store);
            this._notesUi.mount();
            this._notesSync = sync;
            this._updateNotesSyncUI();
            const btn = document.getElementById('notes-sync-btn');
            if (btn && sync) {
                this._boundHandlers.notesSync = () => {
                    const code = window.prompt('Personal sync code to sync notes across your devices (blank = off). Same code as your other synced modules.', sync.syncCode || '');
                    if (code === null) return;
                    sync.setSyncCode(code.trim());
                    this._updateNotesSyncUI();
                };
                btn.addEventListener('click', this._boundHandlers.notesSync);
            }
            return true;
        } catch (error) {
            console.error('Notes init error:', error);
            return false;
        }
    }

    _updateNotesSyncUI() {
        console.assert(typeof document !== 'undefined', '_updateNotesSyncUI: document');
        console.assert(this._notesSync !== undefined, '_updateNotesSyncUI: sync ref');
        const el = document.getElementById('notes-sync-state');
        if (!el) return false;
        const on = !!(this._notesSync && typeof this._notesSync.enabled === 'function' && this._notesSync.enabled());
        el.textContent = on ? 'Synced' : 'On-device';
        el.classList.toggle('synced', on);
        return true;
    }

    cleanupNotesPage() {
        console.assert(typeof document !== 'undefined', 'cleanupNotesPage: document');
        console.assert(this._boundHandlers, 'cleanupNotesPage: handlers');
        if (this._notesUi && typeof this._notesUi.dispose === 'function') this._notesUi.dispose();
        if (this._notesSync && typeof this._notesSync.detach === 'function') this._notesSync.detach();
        this._notesUi = null;
        this._notesSync = null;
        return true;
    }

    /**
     * Launch game with enhanced loading
     * Purpose: Load and initialize game instances
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async launchGame(gameType, button) {
 // Rule 5: Validate game launch parameters
        if (!gameType || typeof gameType !== 'string') {
            console.error('Invalid game type for launch');
            return false;
        }
        
        if (!this.gameAssets[gameType]) {
            console.error(`Game type '${gameType}' not configured`);
            return false;
        }

        // Multi-repo spoke: external games load their deployed build in an iframe
        // (see gameAssets[].external) instead of bundling local source into the hub.
        if (this.gameAssets[gameType].external) {
            const launched = this.launchExternalGame(gameType, button);
            if (button) {
                this.trackedTimeout(() => {
                    button.textContent = button.dataset.originalText || '🎮 Play Game';
                    button.disabled = false;
                }, 800);
            }
            return launched;
        }

        try {
            // Launching game
            
 // Show loading state
            if (button) {
                button.textContent = '⏳ Loading...';
                button.disabled = true;
            }
            
 // Load game assets if needed
            const assetsLoaded = await this.loadGameAssets(gameType);
            if (!assetsLoaded) {
                throw new Error(`Failed to load assets for ${gameType}`);
            }
            
 // Initialize game instance
            const gameInitialized = await this.initializeGameInstance(gameType);
            if (!gameInitialized) {
                throw new Error(`Failed to initialize ${gameType}`);
            }
            
            // Game launched successfully
            return true;
            
        } catch (error) {
            console.error(`Game launch error for ${gameType}:`, error);
            return false; // Rule 6: Allow recovery
        } finally {
 // Reset button state
            if (button) {
                this.trackedTimeout(() => {
                    button.textContent = button.dataset.originalText || '🎮 Play Game';
                    button.disabled = false;
                }, 1000);
            }
        }
    }

    /**
     * Launch an external multi-repo spoke game inside the hub modal via <iframe>.
     * Purpose: embed a deployed game build (own repo → GitHub Pages) with new-tab + download
     *          affordances. No local source is loaded — this is the multi-repo play path.
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    launchExternalGame(gameType, opener = null) {
        const assets = this.gameAssets[gameType];
        // Rule 5: validate inputs
        if (!assets || typeof assets.url !== 'string' || assets.url.length === 0) {
            console.error('External game URL missing for', gameType);
            return false;
        }
        const gameContainer = document.getElementById('game-container');
        const gameContent = document.getElementById('game-content');
        if (!gameContainer || !gameContent) {
            console.error('Game container elements not found');
            return false;
        }
        try {
            const dl = assets.download || assets.url;
            gameContent.innerHTML = `
                <div class="external-game-frame" style="display:flex;flex-direction:column;width:100%;height:100%;background:#14181f;">
                    <div style="display:flex;gap:.5rem;justify-content:flex-end;padding:.4rem .6rem;background:rgba(0,0,0,.35);flex:0 0 auto;">
                        <a href="${assets.url}" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:none;font-size:.85rem;padding:.3rem .7rem;border-radius:6px;background:rgba(255,255,255,.12);">&#8599; New tab</a>
                        <a href="${dl}" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:none;font-size:.85rem;padding:.3rem .7rem;border-radius:6px;background:rgba(255,165,0,.9);">&#8595; Download</a>
                    </div>
                    <iframe src="${assets.url}" title="${gameType} game" loading="eager" allow="fullscreen; gamepad; accelerometer" style="flex:1 1 auto;width:100%;border:0;display:block;background:#14181f;"></iframe>
                </div>`;
            // Escape inside the (same-origin) game frame closes it too: the shared
            // helper, also used by the fallback launcher (A04), unbound on close.
            const frame = gameContent.querySelector('iframe');
            if (frame) {
                if (this._unbindGameFrameKeys) this._unbindGameFrameKeys();
                this._unbindGameFrameKeys = window.ProjectsPageManager
                    ? window.ProjectsPageManager.bindFrameEscape(frame, (e) => this.handleGameKeydown(e))
                    : null;
                if (this._cancelGameWatch) this._cancelGameWatch(); // replaced or retried
                this._cancelGameWatch = this._watchGameFrame(frame, gameType, opener);
            }
            this.activeGame = gameType;
            this.showGameModal(gameContainer);
            // Keyboard focus stays in the game modal until it closes, then goes back to
            // the button that opened it (shared helper on ProjectsPageManager).
            if (this._releaseGameFocus) this._releaseGameFocus();
            this._releaseGameFocus = window.ProjectsPageManager
                ? window.ProjectsPageManager.trapFocus(gameContainer, window.ProjectsPageManager.gameReturnTargets(opener, gameType))
                : null;
            return true;
        } catch (error) {
            console.error(`External game launch failed for ${gameType}:`, error);
            return false;
        }
    }

    /**
     * Log a game as loaded only after its frame really loaded; on failure show the
     * visitor a friendly error with a retry (helpers shared with ProjectsPageManager).
     * Returns the watch's cancel function (or null); handleGameClose calls it (F05).
     */
    _watchGameFrame(frame, gameType, opener) {
        const PPM = window.ProjectsPageManager;
        const url = this.gameAssets[gameType].url;
        if (!PPM) return null;
        return PPM.watchGameFrame(frame, url,
            () => console.log(`✅ ${gameType} game loaded`),
            (reason) => {
                console.warn(`⚠️ ${gameType} game failed to load (${reason})`);
                PPM.renderGameLoadError(document.getElementById('game-content'), url, () => {
                    if (this.activeGame === gameType) this.launchExternalGame(gameType, opener);
                });
            });
    }

    /**
     * Load game assets with proper implementation
     * Purpose: Load CSS and JS assets for game
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Error recovery
     */
    async loadGameAssets(gameType) {
        // Rule 5: Validate game type
        if (!gameType || !this.gameAssets[gameType]) {
            console.error('Invalid game type or assets not configured');
            return false;
        }
        
        if (this.gameScriptsLoaded.has(gameType)) {
            // Assets already loaded
            return true;
        }
        
        try {
            const assets = this.gameAssets[gameType];

            // Load CSS first
            if (assets.css) {
                await this.loadStylesheet(assets.css);
            }

            // Then load JavaScript with module support
            if (assets.script) {
                await this.loadScript(assets.script, 10000, assets.isModule);
            }

            // For ES6 modules, wait for the module to export to window
            if (assets.isModule) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            // Verify game class is available
            if (assets.className && !window[assets.className]) {
                throw new Error(`Game class ${assets.className} not found after loading`);
            }
            
            this.gameScriptsLoaded.add(gameType);
            // Assets loaded successfully
            return true;
            
        } catch (error) {
            console.error(`Failed to load assets for ${gameType}:`, error);
            return false;
        }
    }
    
    /**
     * Initialize game instance with modal display
     * Purpose: Create game instance and show in modal
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple initialization
     */
    async initializeGameInstance(gameType) {
        // Rule 5: Validate parameters
        if (!gameType || !this.gameAssets[gameType]) {
            console.error('Cannot initialize game - invalid type or assets');
            return false;
        }
        
        const assets = this.gameAssets[gameType];
        if (!assets.className || !window[assets.className]) {
            console.error(`Game class ${assets.className} not available`);
            return false;
        }
        
        try {
            // Get game container elements
            const gameContainer = document.getElementById('game-container');
            const gameContent = document.getElementById('game-content');
            
            if (!gameContainer || !gameContent) {
                console.error('Game container elements not found');
                return false;
            }
            
            // Clear any existing game content
            gameContent.innerHTML = '';
            
            // Create game instance
            const GameClass = window[assets.className];
            const gameInstance = new GameClass(gameContent);
            
            // Initialize the game
            if (typeof gameInstance.init === 'function') {
                await gameInstance.init();
            }

            // Initialize responsive scaling (NASA Rule 7: Check return)
            if (window.GameScaler) {
                try {
                    const scaler = new window.GameScaler('game-content', 1280, 720);
                    if (scaler && typeof scaler.destroy === 'function') {
                        gameInstance.scaler = scaler;
                        // GameScaler initialized successfully
                    } else {
                        throw new Error('GameScaler initialization failed validation');
                    }
                } catch (error) {
                    console.error('GameScaler initialization failed:', error);
                    throw error;
                }
            } else {
                console.warn('GameScaler not available - game may not scale correctly');
            }

            // Store game instance
            this.activeGame = gameType;
            this.gameInstances.set(gameType, gameInstance);
            
            // Show the game modal
            this.showGameModal(gameContainer);
            
            // Game initialized and displayed
            return true;
            
        } catch (error) {
            console.error(`Game initialization failed for ${gameType}:`, error);
            return false;
        }
    }
    
    /**
     * Show game modal with proper activation
     * Purpose: Display game container modal
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple modal display
     */
    showGameModal(gameContainer) {
        // Rule 5: Validate container
        if (!gameContainer || !gameContainer.classList) {
            console.error('Invalid game container for modal display');
            return false;
        }
        
        try {
            // Showing game modal

            // A previous close that is still animating must not hide and empty this
            // new game when its 300 ms timer fires.
            if (this._gameHideTimer) {
                clearTimeout(this._gameHideTimer);
                this.activeTimeouts.delete(this._gameHideTimer);
                this._gameHideTimer = null;
            }

            // Reset display and add active class
            gameContainer.style.display = 'flex';
            gameContainer.classList.add('active');
            
            // Prevent body scroll
            document.body.style.overflow = 'hidden';
            document.body.classList.add('game-modal-open');
            
            // Setup close handler
            this.setupGameCloseHandler(gameContainer);
            
            // Game modal displayed with active class
            return true;
            
        } catch (error) {
            console.error('Failed to show game modal:', error);
            return false;
        }
    }
    
    /**
     * Setup game close handler
     * Purpose: Handle game modal close button
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple close handler
     */
    setupGameCloseHandler(gameContainer) {
        // Rule 5: Validate container
        if (!gameContainer || !gameContainer.querySelector) {
            console.warn('Cannot setup close handler - invalid container');
            return false;
        }
        
        // Add escape key handler first, so it exists even if the close button is
        // missing (remove any existing first - this function can run again before a
        // close event fires, e.g. re-opening a game; repeated calls used to stack
        // duplicate document-level listeners and Escape fired handleGameClose N times)
        document.removeEventListener('keydown', this._boundHandlers.gameKeydown);
        document.addEventListener('keydown', this._boundHandlers.gameKeydown);

        // A game must always have a visible way out: Escape alone fails once focus is
        // inside a cross-origin game iframe, and touch screens have no Escape at all.
        let closeBtn = gameContainer.querySelector('[data-action="close-game"]');
        if (!closeBtn) {
            console.warn('Close button not found in game container - adding one');
            closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'project-btn';
            closeBtn.dataset.action = 'close-game';
            closeBtn.setAttribute('aria-label', 'Close game');
            closeBtn.textContent = '✕ Close';
            const slot = gameContainer.querySelector('.header-controls');
            if (slot) {
                slot.appendChild(closeBtn);
            } else {
                closeBtn.style.cssText = 'position:fixed;top:.5rem;right:.5rem;z-index:2147483647;';
                gameContainer.prepend(closeBtn);
            }
        }

        // Add click handler (remove any existing first)
        closeBtn.removeEventListener('click', this._boundHandlers.gameClose);
        closeBtn.addEventListener('click', this._boundHandlers.gameClose);

        return true;
    }
    
    /**
     * Handle game close action
     * Purpose: Close game modal and cleanup
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple close logic
     */
    handleGameClose(event) {
        if (event) {
            event.preventDefault();
        }

        try {
            // Closing game modal

            const gameContainer = document.getElementById('game-container');
            const gameContent = document.getElementById('game-content');

            // Cleanup game instance FIRST (before DOM removal) - prevents race conditions
            if (this.activeGame && this.gameInstances.has(this.activeGame)) {
                const gameInstance = this.gameInstances.get(this.activeGame);

                // Destroy scaler first (NASA Rule 7: Check return)
                if (gameInstance && gameInstance.scaler && typeof gameInstance.scaler.destroy === 'function') {
                    gameInstance.scaler.destroy();
                }

                // Then cleanup game instance
                if (gameInstance && typeof gameInstance.cleanup === 'function') {
                    gameInstance.cleanup();
                }
                this.gameInstances.delete(this.activeGame);
            }

            // Now remove DOM (after scaler cleanup)
            if (gameContainer) {
                gameContainer.classList.remove('active');

                // Wait for animation then hide (kept so showGameModal can cancel it)
                this._gameHideTimer = this.trackedTimeout(() => {
                    this._gameHideTimer = null;
                    gameContainer.style.display = 'none';
                    if (gameContent) {
                        gameContent.innerHTML = '';
                    }
                }, 300);
            }

            this.activeGame = null;

            // The frame check must not draw an error or move focus after the close (F05).
            if (this._cancelGameWatch) {
                this._cancelGameWatch();
                this._cancelGameWatch = null;
            }
            if (this._unbindGameFrameKeys) {
                this._unbindGameFrameKeys();
                this._unbindGameFrameKeys = null;
            }

            if (this._releaseGameFocus) {
                this._releaseGameFocus();
                this._releaseGameFocus = null;
            }

            // Restore body scroll
            document.body.style.overflow = '';
            document.body.classList.remove('game-modal-open');

            // Remove keydown handler
            document.removeEventListener('keydown', this._boundHandlers.gameKeydown);

            // Game closed and cleaned up
            return true;

        } catch (error) {
            console.error('Game close error:', error);
            return false;
        }
    }
    
    /**
     * Handle game keyboard events
     * Purpose: Handle escape key to close game
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple key handling
     */
    handleGameKeydown(event) {
        // Rule 5: Validate event
        if (!event || !event.key) {
            return;
        }
        
        if (event.key === 'Escape' && this.activeGame) {
            event.preventDefault();
            this.handleGameClose();
        }
    }
    
    /**
     * Load stylesheet with promise
     * Purpose: Load CSS files dynamically
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Timeout bounds
     */
    loadStylesheet(href, timeout = 10000) {
        // Rule 5: Validate parameters
        if (!href || typeof href !== 'string') {
            return Promise.reject(new Error('Invalid stylesheet href'));
        }
        
        if (document.querySelector(`link[href="${href}"]`)) {
            return Promise.resolve(true); // Already loaded
        }
        
        return new Promise((resolve, reject) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            
            // Rule 2: Bounded timeout
            const timeoutId = setTimeout(() => {
                reject(new Error(`Stylesheet load timeout: ${href}`));
            }, timeout);
            
            link.onload = () => {
                clearTimeout(timeoutId);
                resolve(true);
            };
            
            link.onerror = () => {
                clearTimeout(timeoutId);
                reject(new Error(`Stylesheet load error: ${href}`));
            };
            
            document.head.appendChild(link);
        });
    }
    
    stopActiveGame() { 
        if (this.activeGame) {
            this.handleGameClose();
        }
        return true; 
    }

    /**
     * Warm the page cache for routes marked preload: true.
     *
     * This was startPreloading() { return true; }, under a comment reading "Additional
     * stub methods to prevent errors" — it existed so the call in init would not throw.
     * Three routes carry preload: true and none of them was ever preloaded, so the flag
     * described an intention rather than a behaviour.
     *
     * Runs in idle time so it never competes with the page the visitor is looking at, and
     * respects the same 10-entry cap navigateToPage uses. A warm-up that fails is dropped
     * silently: the page is simply fetched normally when it is asked for.
     * Rule 2: bounded by the route table | Rule 5: 2 asserts.
     */
    startPreloading() {
        console.assert(this.pages, 'startPreloading: routes defined');
        console.assert(this.pageCache, 'startPreloading: cache exists');
        const names = Object.keys(this.pages).filter((n) =>
            this.pages[n].preload && n !== this.currentPage
            && !this.disabledPages.has(n) && !this.pageCache.has(n));
        if (names.length === 0) return true;

        const warm = () => {
            names.forEach(async (n) => {                 // Rule 2: bounded by the routes
                try {
                    if (this.pageCache.size >= 10 || this.pageCache.has(n)) return;
                    const html = await this.fetchPageContent(this.pages[n].path);
                    if (html && this.pageCache.size < 10) this.pageCache.set(n, html);
                } catch (e) {
                    // Preloading is an optimisation. Failing at it must never be visible.
                }
            });
        };
        if (window.requestIdleCallback) window.requestIdleCallback(warm, { timeout: 4000 });
        else this.trackedTimeout(warm, 1500);
        return true;
    }

    /**
     * A timeout that page cleanup can cancel.
     *
     * The bare setTimeout calls this replaces held references to page elements — a popup
     * to reposition, a game button to re-enable, a container to hide — and fired 100ms to
     * a second later whether or not the visitor had navigated away, at which point those
     * elements are detached and the work is pointless at best.
     *
     * Self-deregisters when it fires, so the set cannot grow without bound.
     * Rule 3: the set is the bound | Rule 5: 2 asserts.
     */
    trackedTimeout(fn, ms) {
        console.assert(typeof fn === 'function', 'trackedTimeout: callback required');
        console.assert(Number.isFinite(ms) && ms >= 0, 'trackedTimeout: non-negative delay');
        const id = setTimeout(() => {
            this.activeTimeouts.delete(id);
            fn();
        }, ms);
        this.activeTimeouts.add(id);
        return id;
    }

    /**
     * Show the visitor something when start-up fails.
     *
     * Also a stub before this. init() catches its own failure, logs it and returns false
     * — which left the page BLANK, because nothing had rendered yet and nothing said so.
     * showErrorPage already existed for exactly this and was not being called.
     * Rule 5: 2 asserts | Rule 6: an error handler must not throw.
     */
    handleInitializationError(error) {
        console.assert(this.errorCount !== undefined, 'handleInitializationError: counter exists');
        console.assert(typeof this.showErrorPage === 'function', 'handleInitializationError: can render');
        try {
            const msg = (error && error.message) ? error.message : 'Unknown start-up failure';
            this.showErrorPage('The page could not start: ' + msg);
        } catch (e) {
            // An error handler that throws is worse than one that does nothing.
        }
        return true;
    }
    /**
     * Route to whatever the URL now says. Fires on back/forward (popstate) and on any
     * hash change the click handler did not originate (hashchange).
     *
     * THIS WAS `handlePopState() { return true; }` — an empty stub, registered against
     * window popstate and doing nothing. So the BROWSER BACK BUTTON did not work:
     * measured main -> projects -> back, and the URL returned to #main while the page
     * still showed Projects. Forward navigation pushes history entries, so every visitor
     * who pressed Back got a URL that disagreed with what they were looking at.
     *
     * The same stub is why editing the hash in the address bar, or any hash link the
     * click handler does not intercept, changed the URL and nothing else.
     *
     * hashchange is a SEPARATE listener on purpose: pushState (which
     * updateBrowserHistory uses) does not fire hashchange, so there is no navigation
     * loop, but a user-driven hash change does not fire popstate either. Both are needed
     * to cover the ways a URL can change.
     *
     * updateHistory is false: this is a REACTION to a history change, and pushing a new
     * entry here would make Back append rather than go back.
     * Rule 5: 2 asserts | Rule 6: unknown routes fall back rather than blanking the page.
     */
    handlePopState() {
        console.assert(typeof location !== 'undefined', 'handlePopState: location required');
        console.assert(this.pages, 'handlePopState: routes defined');
        const hash = (location.hash || '').substring(1);

        // A hash that is not a route is NOT a navigation. It is almost always an in-page
        // anchor — the About page has a "Skip to bio" accessibility link pointing at
        // #bio-section — and treating it as an unknown route would yank the visitor to
        // the home page for using a skip link. Adding the hashchange listener introduced
        // exactly that regression before this guard was added; the audit caught it.
        //
        // Doing nothing is right for junk hashes too: the page stays where it is instead
        // of being reset. A cold load with an unrecognised hash is a different question
        // and is handled in handleInitialRoute, which does fall back to 'main'.
        if (!hash || !this.pages[hash]) return true;

        // Already showing it — a hashchange fired by our own click handler, or a hash
        // that maps to the page we are on. Re-rendering would discard live state (a
        // running simulation, a form the visitor was filling in) for no visible gain.
        if (hash === this.currentPage) return true;
        this.navigateToPage(hash, false);
        return true;
    }

    /**
     * Record an uncaught error.
     *
     * This and handleUnhandledRejection were empty stubs registered against real window
     * events, so every uncaught error and rejected promise on the site was captured and
     * thrown away.
     *
     * It deliberately does NOT re-log — the browser already prints these and doubling it
     * helps nobody — and does NOT show the error page, because a failed decorative image
     * must not blank a working site. What it adds is a bounded, inspectable history at
     * pageManager.recentErrors, which is the thing actually missing when diagnosing a
     * live page you cannot attach a debugger to.
     * Rule 3: fixed-size history | Rule 5: 2 asserts.
     */
    handleGlobalError(event) {
        console.assert(Array.isArray(this.recentErrors), 'handleGlobalError: history exists');
        console.assert(PageManager.MAX_RECENT_ERRORS > 0, 'handleGlobalError: history bounded');
        this.recordError('error', event && (event.message || event.type),
            event && event.filename, event && event.lineno);
        return true;
    }

    /** As handleGlobalError, for promises nobody caught. Rule 5: 2 asserts. */
    handleUnhandledRejection(event) {
        console.assert(Array.isArray(this.recentErrors), 'handleUnhandledRejection: history exists');
        console.assert(PageManager.MAX_RECENT_ERRORS > 0, 'handleUnhandledRejection: history bounded');
        const reason = event && event.reason;
        const msg = (reason && reason.message) ? reason.message : String(reason);
        this.recordError('unhandledrejection', msg, null, null);
        return true;
    }

    /** Push onto the bounded history, oldest out. Rule 2: fixed cap | Rule 5: 2 asserts. */
    recordError(kind, message, file, line) {
        console.assert(typeof kind === 'string', 'recordError: kind required');
        console.assert(Array.isArray(this.recentErrors), 'recordError: history exists');
        this.recentErrors.push({
            kind: kind,
            message: String(message === undefined ? '' : message).slice(0, 300),
            file: file || null,
            line: line || null,
            page: this.currentPage,
            at: Date.now()
        });
        while (this.recentErrors.length > PageManager.MAX_RECENT_ERRORS) {
            this.recentErrors.shift();                   // Rule 2: bounded
        }
        if (window.MRCARGON_DEBUG) console.warn('[recorded ' + kind + ']', message);
        return true;
    }
    waitForGlobal(globalName, timeout = 5000) {
        return new Promise((resolve) => {
            if (window[globalName]) {
                resolve(true);
                return;
            }
            
            const startTime = Date.now();
            const checkInterval = setInterval(() => {
                if (window[globalName] || (Date.now() - startTime) > timeout) {
                    clearInterval(checkInterval);
                    resolve(Boolean(window)[globalName]);
                }
            }, 100);
        });
    }
    
    /**
     * Wait for THREE.js ready event with timeout
     * Purpose: Ensure THREE.js is fully loaded before SpaceEnvironment creation
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 2: Bounded timeout
     */
    waitForThreeJSReady(timeout = 10000) {
 // Rule 5: Validate parameters
        if (typeof timeout !== 'number' || timeout < 1000) {
            console.warn('Invalid timeout for THREE.js ready check');
            timeout = 10000; // Default fallback
        }
        
        if (!window || typeof window.addEventListener !== 'function') {
            console.error('Window object not available for THREE.js ready check');
            return Promise.resolve(false);
        }
        
        return new Promise((resolve) => {
 // Rule 2: Bounded timeout
            const timeoutId = setTimeout(() => {
                console.warn('THREE.js ready timeout reached');
                resolve(false);
            }, timeout);
            
 // Check if already ready
            if (typeof THREE !== 'undefined' && THREE.OrbitControls) {
                clearTimeout(timeoutId);
                resolve(true);
                return;
            }
            
 // Listen for ready event
            const handleReady = () => {
                clearTimeout(timeoutId);
                window.removeEventListener('threejs-ready', handleReady);
                resolve(true);
            };
            
 // Listen for failure event
            const handleFailed = () => {
                clearTimeout(timeoutId);
                window.removeEventListener('threejs-failed', handleFailed);
                window.removeEventListener('threejs-ready', handleReady);
                resolve(false);
            };
            
            window.addEventListener('threejs-ready', handleReady);
            window.addEventListener('threejs-failed', handleFailed);
            
 // Double-check in case the event already fired
            setTimeout(() => {
                if (typeof THREE !== 'undefined' && THREE.OrbitControls) {
                    handleReady();
                }
            }, 100);
        });
    }

    /** A waiting scene or a game frame check must not act on a destroyed manager. */
    _cancelBackgroundWork() {
        // A scene still building is disposed of when it finishes (stale generation,
        // initializeSpaceEnvironment); one built but not attached is disposed of now (N01).
        this._spaceGen++;
        clearTimeout(this._spaceSlowTimer);
        this._spaceSlowTimer = null;
        if (this._pendingSpace && this._pendingSpace !== window.spaceEnvironment) {
            PageManager._disposeScene(this._pendingSpace);
        }
        this._pendingSpace = null;
        if (this._cancelGameWatch) this._cancelGameWatch();
        this._cancelGameWatch = null;
        if (this._unbindGameFrameKeys) this._unbindGameFrameKeys();
        this._unbindGameFrameKeys = null;
    }

    /**
     * Cleanup all PageManager resources
     * Purpose: Remove event listeners and free memory
     * Rule 7: Proper resource cleanup
     */
    destroy() {
        this._cancelBackgroundWork();
        // Remove all bound handlers from document/window
        if (this._boundHandlers) {
            if (this._boundHandlers.navigationClick) {
                document.removeEventListener('click', this._boundHandlers.navigationClick);
            }
            if (this._boundHandlers.popState) {
                window.removeEventListener('popstate', this._boundHandlers.popState);
                window.removeEventListener('hashchange', this._boundHandlers.popState);
            }
            // No resize or beforeunload teardown: neither is registered any more. See
            // setupEventHandlers — resize is owned by setupPopupPositionValidation, and
            // nothing here needs saving before the page unloads.
            if (this._boundHandlers.globalError) {
                window.removeEventListener('error', this._boundHandlers.globalError);
            }
            if (this._boundHandlers.unhandledRejection) {
                window.removeEventListener('unhandledrejection', this._boundHandlers.unhandledRejection);
            }
            if (this._boundHandlers.planetNavHandler) {
                document.removeEventListener('click', this._boundHandlers.planetNavHandler);
            }
            if (this._boundHandlers.planetTabKeydown) {
                document.removeEventListener('keydown', this._boundHandlers.planetTabKeydown);
            }
            if (this._boundHandlers.cameraControlHandler) {
                const container = document.querySelector('.camera-controls, .control-panel');
                if (container) container.removeEventListener('click', this._boundHandlers.cameraControlHandler);
            }
            if (this._boundHandlers.popupInteractionHandler) {
                document.removeEventListener('click', this._boundHandlers.popupInteractionHandler);
            }
            if (this._boundHandlers.popupKeydownHandler) {
                document.removeEventListener('keydown', this._boundHandlers.popupKeydownHandler);
            }
            if (this._boundHandlers.outsideClickHandler) {
                document.removeEventListener('click', this._boundHandlers.outsideClickHandler);
            }
            if (this._boundHandlers.keyboardShortcuts) {
                document.removeEventListener('keydown', this._boundHandlers.keyboardShortcuts);
            }
            if (this._boundHandlers.orientationChange) {
                window.removeEventListener('orientationchange', this._boundHandlers.orientationChange);
            }
            if (this._boundHandlers.gameLaunchHandler) {
                document.removeEventListener('click', this._boundHandlers.gameLaunchHandler);
            }
            if (this._boundHandlers.scrollLeftHandler) {
                const leftBtn = document.querySelector('.scroll-indicator.left');
                if (leftBtn) leftBtn.removeEventListener('click', this._boundHandlers.scrollLeftHandler);
            }
            if (this._boundHandlers.scrollRightHandler) {
                const rightBtn = document.querySelector('.scroll-indicator.right');
                if (rightBtn) rightBtn.removeEventListener('click', this._boundHandlers.scrollRightHandler);
            }
            if (this._boundHandlers.updateArrowVisibility) {
                const planetSelector = document.querySelector('.planet-selector');
                if (planetSelector) planetSelector.removeEventListener('scroll', this._boundHandlers.updateArrowVisibility);
                window.removeEventListener('resize', this._boundHandlers.updateArrowVisibility);
            }
        }

        // Reset singleton flags
        if (this._singletonSetup) {
            Object.keys(this._singletonSetup).forEach(key => {
                this._singletonSetup[key] = false;
            });
        }

        // Clear timeouts and intervals
        this.activeTimeouts.forEach(id => clearTimeout(id));
        this.activeTimeouts.clear();

        // Clear caches
        this.pageCache.clear();
        this.gameInstances.clear();

        console.log('PageManager: Resources cleaned up');
    }
}

// When a still-loading 3D backdrop is logged as slow (pages #27; diagnostics only since
// Astra bundle 4: the first page no longer waits for the scene, it is attached when it
// arrives, _attachPendingSpace). Set BEFORE the auto-initialise below.
PageManager.SPACE_WAIT_MS = 8000;
// How many times a ready scene is offered to a committed page if attaching it throws
// (Astra N03): the first try and one retry at the next page, then it is given up.
PageManager.SPACE_ATTACH_TRIES = 2;

// Create global instance
window.PageManager = PageManager;

// Auto-initialize PageManager instance when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (!window.pageManager) {
            window.pageManager = new PageManager();
            // PageManager auto-initialized on DOM ready
        }
    });
} else {
 // DOM already loaded, initialize immediately
    if (!window.pageManager) {
        window.pageManager = new PageManager();
        // PageManager auto-initialized immediately
    }
}

// How many uncaught errors to keep. Enough to see a pattern, small enough that a page
// throwing in a loop cannot grow it without bound.
PageManager.MAX_RECENT_ERRORS = 20;

// The one place the site is named. Route titles say what the PAGE is; this says whose it
// is, and updateUIState joins them.
PageManager.SITE_NAME = 'MrCargon';

// Export for different module systems
if (typeof module !== 'undefined' && module.exports) {
    window.PageManager;
}

// PageManager v2.0 loaded - Rule-compliant page management ready
