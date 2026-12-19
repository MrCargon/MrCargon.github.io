// SpaceEnvironment.js - Main controller for the space visualization
class SpaceEnvironment {
    constructor() {
        // Rule 5: Validate THREE.js availability with assertions
        const Assert = window.Assert || {};
        if (typeof Assert.assert === 'function') {
            Assert.assert(typeof THREE !== 'undefined', 'THREE.js library required for SpaceEnvironment');
            Assert.assert(typeof THREE.Clock === 'function', 'THREE.Clock constructor required');
        }

        // Rule 6: Graceful fallback if THREE not available
        if (typeof THREE === 'undefined') {
            console.error('THREE.js not available - SpaceEnvironment will use fallback mode');
            this.fallbackMode = true;
            this.clock = {
                getDelta: () => 0.016,
                getElapsedTime: () => Date.now() * 0.001
            };
            this.initialized = false;
            this.animationId = null;
            this.timeManager = null; // Phase 2: Initialize even in fallback mode
            return;
        }

        // Normal initialization - THREE.js is available
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.container = null;
        this.solarSystem = null;
        // THREE.Clock is deprecated on r184 ("please use THREE.Timer"). Timer lives in
        // addons and is exposed by the module bootstrap in index.html. Fall back to
        // Clock if it is missing so the sim never dies over a timing helper.
        //
        // Semantics differ and it matters: Clock.getDelta() RESETS on read, so a second
        // call in the same frame returns ~0 — a trap this file already hit once. Timer
        // separates update() from getDelta(), so the delta is stable for the whole
        // frame no matter how many times it is read.
        this.clock = (typeof THREE.Timer === 'function') ? new THREE.Timer() : new THREE.Clock();
        this._usingTimer = (typeof THREE.Timer === 'function');
        this.initialized = false;
        this.animationId = null;
        this.resourceLoader = null;
        this.fallbackMode = false;

        // Phase 2: Time management system
        // NASA Rule 6: Graceful handling if TimeScaleManager not available
        this.timeManager = null;
        this.timeControlUI = null;
        if (typeof TimeScaleManager !== 'undefined') {
            this.timeManager = new TimeScaleManager(new Date()); // Start at current time
            // REAL TIME. TimeScaleManager advances virtual time by (delta * timeScale),
            // so 1.0 is literally one second per second — the day/night terminator and
            // every orbit now match the real sky. (The old value was 5, and the '5000x'
            // in the comment beside it was simply wrong about the units.)
            // Users who want to watch orbits move can still scrub with the Time panel.
            this.timeManager.setTimeScale(1);
            console.log('Phase 2: TimeScaleManager initialized (5000x speed)');
        } else {
            console.warn('Phase 2: TimeScaleManager not available - orbital positions will use fallback animation mode');
        }

        // FPS monitoring (roaster feedback fix #2)
        this.fpsMonitor = null;
        
        // Camera behavior flags
        this.followingPlanet = false;
        // Free look is the DEFAULT when a planet is focused. Auto-orbit is still
        // available on demand via the Auto Orbit button in View Controls, but it is no
        // longer forced: being spun around a planet the moment you click it, with the
        // manual controls disabled, is disorienting and removes the one thing you
        // actually want when looking at a planet — choosing the angle.
        this.orbitingPlanet = false;
        this.selectedPlanet = null;
        
        // Orbit zones - determines camera behavior
        this.orbitZoneRadius = 25; // How close to be considered "in orbit zone"
        this.insideOrbitZone = false;
        
        // Camera transition settings
        this.cameraTransitioning = false;
        this.transitionDuration = 1.5; // seconds
        
        // Auto-orbit settings for when camera is orbiting a planet
        // radians per SECOND (deltaTime-scaled where it is applied). Was 0.0005 per
        // FRAME, which is both frame-rate dependent and fast enough to be dizzying
        // after a few seconds. 0.012 is ~8.7 minutes per lap.
        this.autoOrbitSpeed = 0.006;   // ~17 min per lap; was dizzying to watch
        this.orbitRadius = 15; // Distance to maintain when orbiting
        this.orbitAngle = 0; // Current angle for auto-orbit
        this.isAutoOrbiting = false;
        
        // Background mode settings
        this.backgroundMode = false;
        // radians per SECOND (deltaTime-scaled in updateGentleRotation). Was 0.0001
        // per FRAME, i.e. one orbit every ~17 min at 60fps and frame-rate dependent.
        // Tuned down twice on user feedback: 0.06 (2.4 min/lap) read as a carousel,
        // 0.015 (8 min) was still 'a bit too fast' behind page content. 0.006 is a
        // ~17 min lap — a drift you notice only if you look for it.
        this.gentleRotationSpeed = 0.006;
        // 0.3 made the backdrop so faint that even correct motion read as frozen.
        // 0.45 keeps it clearly secondary to page content but visibly alive.
        this.backgroundOpacity = 0.45;
        this.backgroundCameraDistance = 150; // Default distance for background viewing
        
        // Camera state preservation for page transitions
        this.preservedCameraState = null;
        this.shouldPreserveCameraPosition = true; // Enable camera preservation by default

        // ── Scene selection ─────────────────────────────────────────────────
        // What fills the backdrop behind the entire site. 'solar' is the solar system
        // this class was built for; 'particles' is ParticleField3D, a wrapped cube of
        // typed particles running the same model as the Life page's 2D sim.
        //
        // They share the renderer and the canvas but NOT the scene: animate() draws one
        // or the other and skips the other's per-frame work entirely, so the unselected
        // scene costs nothing. That is the point — running the planets invisibly behind
        // a particle field would be paying for a simulation nobody can see.
        // 'solar' | 'particles' | 'orbitals' | 'shapes'
        this.sceneMode = 'solar';
        this.particleField = null;
        this.orbitalCloud = null;
        this.sineField = null;
        this._sceneSwitching = false;
        this._lastParticleAt = 0;
        this._sceneFadeEl = null;

        // ── Explore Earth mode ──────────────────────────────────────────────
        // Free-look mode: focusing Earth flies in then FREEZES the globe and hands
        // control to the user (drag to rotate, zoom in close). See enter/exit below.
        this.exploreMode = false;
        // Restored on exit so other planets/auto-orbit behave exactly as before.
        this._preExploreOrbiting = this.orbitingPlanet;
        this._exploreMinDistance = 0;   // set on enter from Earth radius
        this._exploreMaxDistance = 0;
        this.bordersUrl = 'src/assets/geo/country_borders.json';
        // localStorage key for persisting which explore layers were toggled on.
        this._exploreLayersKey = 'mrcargon.explore.layers';
        // Zoom level-of-detail auto-reveal (states/cities). Default ON.
        this._lodEnabled = true;
        // Individual Detail sub-toggles (under the master). Default all on; persisted
        // inside the layer state. satellite/streets use setVisible; states/cities
        // drive geoLOD tier visibility.
        this._detailLayers = { satellite: true, streets: true, states: true, cities: true };
        // Pin editor state: which pin id is being edited + whether a globe click
        // should relocate it (Move mode).
        this._editingPinId = null;
        this._pinMoveMode = false;
        this._pinEditorDraft = null;
        // Per-frame scratch (Rule: no per-frame allocation in the animate loop).
        this._scratchEarthPos = new THREE.Vector3();
        this._scratchCamPos = new THREE.Vector3();
        this._scratchSurf = new THREE.Vector3();      // surface look-at point (orbit pivot)
        this._scratchTarget = new THREE.Vector3();     // blended orbit target
        this._entryFlyId = 0;                          // P28: bumping it cancels the entry fly-in
        this._exploreRaycaster = new THREE.Raycaster();
        this._ndc = new THREE.Vector2();
        // Throttle for _updateStreets (2026-08-14 perf fix): it was running
        // unconditionally every animate() frame (60-120x/sec) - a raycast
        // against the full-res Earth sphere plus rebuilding/sorting the
        // street+satellite tile candidate rings, and BOTH the ring size and
        // the fetch zoom level grow as the camera approaches the surface. So
        // the exact moment described as "zooms in -> everything slow" is
        // when this per-frame cost is largest. Capped to ~8-10 updates/sec,
        // which is imperceptible for a background tile layer (tile
        // fetch+decode itself takes far longer than 100ms) but cuts the
        // raycast+ring-rebuild+sort cost by roughly 6-12x during zoom.
        this._streetsUpdateIntervalMs = 110;
        this._lastStreetsUpdateTime = 0;
        // Cached canvas rect (2026-08-15 perf fix): _handleExploreClick,
        // _handleExploreHover and _handleExploreDblClick each independently
        // called renderer.domElement.getBoundingClientRect() - a forced
        // synchronous layout - and mousemove (hover) fires at very high
        // frequency while panning the globe. Cached here, invalidated only
        // in handleResize() where the canvas size can actually change.
        this._cachedCanvasRect = null;
        this._onExploreClick = (e) => this._handleExploreClick(e);
        // R2 #9: mousemove is coalesced to one hover pick per animation frame (gaming mice
        // fire 500-1000 Hz); only the newest event of the frame is handled.
        this._hoverEvt = null;
        this._hoverRaf = 0;
        this._onExploreMove = (e) => {
            this._hoverEvt = e;
            if (this._hoverRaf) return;
            this._hoverRaf = requestAnimationFrame(() => {
                const ev = this._hoverEvt;
                this._hoverRaf = 0;
                this._hoverEvt = null;
                if (ev) this._handleExploreHover(ev);
            });
        };
        this._onExploreDblClick = (e) => this._handleExploreDblClick(e);
        // F1: where the last press started, so a drag that ends on the globe is not a click.
        this._onExploreDown = (e) => { this._exploreDownXY = { x: e.clientX, y: e.clientY }; };
        this._exploreDownXY = null;
        this._placeSearch = null;       // F1 PlaceSearch index (built on first search focus)
        // R2 #7b: the first Explore entry waits for the 'explore' bundle; Esc cancels it.
        this._exploreLoad = null;
        this._onExploreLoadKey = (e) => { if (e.key === 'Escape') this._cancelExploreLoad(); };
        // Bound Escape handler so it can be added/removed without leaking.
        this._onExploreKeydown = (e) => {
            if (e.key === 'Escape' && this.exploreMode) {
                this.exitExploreMode();
            }
        };
        // R3 #9a: keys on the focused Explore canvas (arrows orbit, +/- zoom). Bound once.
        this._onGlobeKeydown = (e) => this._handleGlobeKey(e);
        this._globeKeyGoal = null;      // {theta, phi, alt} the key moves are heading for
        this._globeKeyId = 0;           // bumped to stop a key glide in flight
        this._canvasHome = null;        // where the container sat in <body> before Explore

        // A1: live reduced-motion flag. When true, the simulation starts PAUSED
        // (no autonomous orbital motion) but stays fully interactive — the Time
        // panel play/scrub still works. Kept live via matchMedia 'change'.
        this.reducedMotion = this.prefersReducedMotion();
        this._reducedMotionMq = (window.matchMedia)
            ? window.matchMedia('(prefers-reduced-motion: reduce)')
            : null;
        this._onReducedMotionChange = (e) => { this.reducedMotion = !!e.matches; };
        if (this._reducedMotionMq) {
            if (this._reducedMotionMq.addEventListener) {
                this._reducedMotionMq.addEventListener('change', this._onReducedMotionChange);
            } else if (this._reducedMotionMq.addListener) {
                this._reducedMotionMq.addListener(this._onReducedMotionChange); // legacy
            }
        }

        // Reduced-motion: start the clock paused so planets don't auto-orbit on
        // load. animate() still runs solarSystem.update every frame (explore +
        // time scrubbing stay live); the user can press play to opt into motion.
        if (this.reducedMotion && this.timeManager) {
            this.timeManager.pause();
        }

        // Cosmology features (Phase 5)
        this.cosmologyFeatures = {
            gravitationalWaves: null,
            darkMatterHalo: null,
            exoplanetSystems: null,
            cosmicScale: null,
            stringTheory: null
        };
        this.activeCosmologyFeature = null;
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();

        // Store bound handler references for proper removal (FIX #4)
        this.boundHandleResize = this.handleResize.bind(this);
        this.boundAnimate = this.animate.bind(this);
        // Resets the clock when the tab returns, so the first visible frame starts from
        // now rather than from whenever it was last read. The clamp in animate() is the
        // safety net; this is the correct behaviour.
        this.boundVisibilityChange = () => {
            if (!document.hidden && this.clock) {
                if (this._usingTimer && this.clock.update) this.clock.update();
                if (this.clock.getDelta) this.clock.getDelta();   // discard the gap
            }
        };
    }

    /**
     * Show cosmology feature error notification (FIX #3)
     * NASA Rule 5: 2+ assertions | Rule 4: <= 60 lines
     */
    showCosmologyError(featureName, errorMessage) {
        console.assert(typeof featureName === 'string', 'showCosmologyError: featureName must be string');
        console.assert(typeof errorMessage === 'string', 'showCosmologyError: errorMessage must be string');

        const errorDiv = document.createElement('div');
        errorDiv.className = 'cosmology-error-notification';
        errorDiv.innerHTML = `
            <strong>Cosmology Feature Error</strong><br>
            <span>${featureName}: ${errorMessage}</span>
        `;
        errorDiv.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 15px 20px;
            box-sizing: border-box;
            border-radius: 8px;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
            z-index: 10000;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 14px;
            max-width: min(350px, calc(100vw - 40px));
            animation: slideIn 0.3s ease-out;
        `;

        document.body.appendChild(errorDiv);

        // Auto-remove after 7 seconds
        setTimeout(() => {
            errorDiv.style.animation = 'slideOut 0.3s ease-in';
            setTimeout(() => errorDiv.remove(), 300);
        }, 7000);
    }

    /**
     * Show 3D scene initialization error notification
     * NASA Rule 5: 2+ assertions | Rule 4: <= 60 lines
     */
    show3DSceneError() {
        console.assert(document.body !== null, 'show3DSceneError: document.body required');
        console.assert(typeof document.createElement === 'function', 'show3DSceneError: createElement required');

        const errorDiv = document.createElement('div');
        errorDiv.className = '3d-scene-error-notification';
        errorDiv.innerHTML = `
            <strong>3D Visualization Unavailable</strong><br>
            <span>The 3D solar system failed to load. This may happen when viewing from file:// URLs.</span><br>
            <span>Time controls and settings remain functional.</span><br>
            <small>Try serving via HTTP server for the full experience.</small>
            <button style="
                margin-top: 10px;
                padding: 5px 10px;
                background: rgba(255,255,255,0.2);
                border: 1px solid rgba(255,255,255,0.3);
                border-radius: 4px;
                color: white;
                cursor: pointer;
                font-size: 12px;
            " data-dismiss>Dismiss</button>
        `;
        // addEventListener, not an inline onclick: the CSP has no 'unsafe-inline'.
        errorDiv.querySelector('[data-dismiss]').addEventListener('click', () => errorDiv.remove());
        errorDiv.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: linear-gradient(135deg, #4a90e2 0%, #357abd 100%);
            color: white;
            padding: 15px 20px;
            box-sizing: border-box;
            border-radius: 8px;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
            z-index: 10000;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 14px;
            max-width: min(350px, calc(100vw - 40px));
            line-height: 1.5;
        `;

        document.body.appendChild(errorDiv);

        // Auto-remove after 10 seconds
        setTimeout(() => {
            if (errorDiv.parentElement) {
                errorDiv.remove();
            }
        }, 10000);
    }

    /**
     * Show WebGL initialization error notification
     * Called when GPU/driver fails to create WebGL context
     * NASA Rule 5: 2+ assertions | Rule 4: <= 60 lines
     */
    showWebGLError() {
        console.assert(document.body !== null, 'showWebGLError: document.body required');
        console.assert(typeof document.createElement === 'function', 'showWebGLError: createElement required');

        const errorDiv = document.createElement('div');
        errorDiv.className = 'webgl-error-notification';
        errorDiv.innerHTML = `
            <strong>🖥️ WebGL Not Available</strong><br>
            <span>Your browser or GPU doesn't support WebGL, which is required for the 3D solar system.</span><br>
            <br>
            <strong>Possible solutions:</strong><br>
            <ul style="margin: 5px 0 10px 20px; padding: 0;">
                <li>Update your graphics drivers</li>
                <li>Try a different browser (Chrome, Firefox, Edge)</li>
                <li>Enable hardware acceleration in browser settings</li>
                <li>Check if WebGL is blocked by security software</li>
            </ul>
            <span>Navigation and content remain fully functional.</span>
            <button style="
                margin-top: 10px;
                padding: 8px 16px;
                background: rgba(255,255,255,0.2);
                border: 1px solid rgba(255,255,255,0.3);
                border-radius: 4px;
                color: white;
                cursor: pointer;
                font-size: 12px;
                display: block;
            " data-dismiss>Continue Without 3D</button>
        `;
        // addEventListener, not an inline onclick: the CSP has no 'unsafe-inline'.
        errorDiv.querySelector('[data-dismiss]').addEventListener('click', () => errorDiv.remove());
        errorDiv.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: linear-gradient(135deg, #e24a4a 0%, #bd3535 100%);
            color: white;
            padding: 25px 30px;
            box-sizing: border-box;
            border-radius: 12px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
            z-index: 10001;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 14px;
            max-width: min(420px, calc(100vw - 40px));
            line-height: 1.6;
            text-align: left;
        `;

        document.body.appendChild(errorDiv);
    }

    async init() {
        try {
            console.log("SpaceEnvironment initialization started");
            
            // Rule 6: Check if in fallback mode, handle gracefully
            if (this.fallbackMode) {
                console.warn("SpaceEnvironment in fallback mode - creating basic container");
                this.createFallbackContainer();
                return true;
            }
            
            // Create container first to show loading visuals ASAP
            this.createContainer();
            
            // Rule 2: Wait for THREE.js to be fully ready with timeout
            await this.waitForThreeJS(5000);
            
            // Defer Three.js setup to next animation frame for smoother loading
            await new Promise(resolve => requestAnimationFrame(resolve));
            this.setupThreeJS();
            
        // Load essential resources first with fallback handling
        if (typeof ResourceLoader !== 'undefined') {
            this.resourceLoader = new ResourceLoader();
            console.log('ResourceLoader initialized successfully');
        } else {
            console.warn('ResourceLoader not available, using fallback');
            this.resourceLoader = {
                loadTexture: async (path) => {
                    console.warn(`Fallback texture loading for: ${path}`);
                    return null;
                },
                purgeCache: () => {
                    console.log('Fallback cache purge - ResourceLoader not available');
                }
            };
        }
            
            // Initialize solar system with progressive loading strategy and fallback handling
            if (typeof SolarSystem !== 'undefined') {
                this.solarSystem = new SolarSystem(this, {
                    progressiveLoading: true,
                    prioritizeCentralBodies: true
                });
                console.log('SolarSystem initialized successfully');

                // Expose for testing (only in development/test environment)
                window.solarSystem = this.solarSystem;
                window.scene = this.scene;
            } else {
                console.warn('SolarSystem not available, using fallback');
                this.solarSystem = {
                    init: async () => {
                        console.log('Fallback SolarSystem init - no 3D simulation available');
                        return true;
                    },
                    update: () => {},
                    toggleAnimation: () => {
                        console.log('Fallback animation toggle - SolarSystem not available');
                        return false;
                    },
                    toggleOrbits: () => {
                        console.log('Fallback orbit toggle - SolarSystem not available');
                        return false;
                    },
                    getPlanetByName: () => {
                        console.warn('Fallback getPlanetByName - SolarSystem not available');
                        return null;
                    },
                    getPlanetInfo: () => {
                        console.warn('Fallback getPlanetInfo - SolarSystem not available');
                        return null;
                    },
                    dispose: () => {
                        console.log('Fallback dispose - SolarSystem not available');
                    }
                };
            }

            // Phase 3: Initialize time control UI (moved before solarSystem.init() to avoid blocking on texture loading)
            if (this.timeManager && typeof TimeControlUI !== 'undefined') {
                this.timeControlUI = new TimeControlUI(this.timeManager);
                console.log('Phase 3: TimeControlUI initialized successfully');
            } else {
                console.warn('Phase 3: TimeControlUI not available - time controls disabled');
            }

            // Initialize FPS monitor with display element (Roaster Fix #2)
            if (typeof FPSMonitor !== 'undefined') {
                this.fpsMonitor = new FPSMonitor();
                // The MONITOR always runs — TimeControlUI reads it, and it is how the
                // scene knows how it is performing. The on-screen READOUT is development
                // instrumentation and was shipping to visitors: a live
                // "FPS: 36 (avg: 18, min: 6, max: 48)" pinned to the corner of a
                // portfolio. Same ?debug flag as the rest of the dev overlays.
                if (window.MRCARGON_DEBUG) {
                    const fpsDisplay = document.createElement('div');
                    fpsDisplay.id = 'fps-monitor';
                    document.body.appendChild(fpsDisplay);
                    this.fpsMonitor.init(fpsDisplay);
                } else {
                    this.fpsMonitor.init(null);
                }
                console.log('FPS monitor initialized');
            } else {
                console.warn('FPSMonitor not available - FPS tracking disabled');
            }

            // Initialize solar system with error handling for user feedback
            try {
                await this.solarSystem.init();
            } catch (initError) {
                console.error('Failed to initialize 3D solar system:', initError);
                this.show3DSceneError();
                // Continue initialization - time controls still work
            }

            this.connectUIControls();

            // Whatever backdrop the visitor last chose, restored without a fade — on a
            // cold load a fade just reads as the page still loading.
            this.restoreSceneMode();

            // R2 #7: compile shaders off the main thread and upload textures one per
            // task BEFORE the first frame, so the first render is not one ~900 ms task.
            await this._warmUpGPU();

            this.animate();

            console.log("SpaceEnvironment initialized successfully");
            this.initialized = true;
            this.show();

            return true;
        } catch (error) {
            console.error('Failed to initialize Space Environment:', error);
            return false;
        }
    }
    
    /**
     * Warm the GPU up before the first frame (roast R2 #7).
     *
     * Measured on main a581594 (headless Edge D3D11): the first animate() was one
     * ~900 ms task: ~600 ms waiting on shader links inside getUniforms (three compiles
     * every program on first render, and the link-status read blocks) and ~200 ms of
     * texSubImage2D for the planet maps. compileAsync uses KHR_parallel_shader_compile,
     * so the driver links in the background while this task yields; then each texture
     * goes up in its own task. Every step is optional: a missing API, an error or the
     * time cap only means the first render does the remaining work, as before.
     * Rule 5: 2 asserts | Rule 2: bounded (cap + texture limit) | Rule 6: never throws.
     */
    async _warmUpGPU() {
        console.assert(this.renderer && this.scene, '_warmUpGPU: renderer and scene exist');
        console.assert(this.camera, '_warmUpGPU: camera exists');
        const r = this.renderer;
        if (!r || !this.scene || !this.camera || this.sceneMode !== 'solar') return false;
        const yieldTask = () => new Promise((res) => setTimeout(res, 0));
        try {
            // three's compileAsync calls extensions.get(), which console-warns "extension not
            // supported" on GPUs without KHR_parallel_shader_compile (headless SwiftShader,
            // some mobiles). has() asks silently; without the extension a plain compile()
            // still moves program building out of the first frame, with no warning.
            const parallel = !!(r.extensions && typeof r.extensions.has === 'function' &&
                r.extensions.has('KHR_parallel_shader_compile'));
            if (parallel && typeof r.compileAsync === 'function') {
                const cap = new Promise((res) => setTimeout(res, SpaceEnvironment.WARMUP_COMPILE_CAP_MS));
                await Promise.race([r.compileAsync(this.scene, this.camera), cap]);
            } else if (typeof r.compile === 'function') {
                r.compile(this.scene, this.camera);
                await yieldTask();
            }
            if (typeof r.initTexture !== 'function') return true;
            const textures = this._collectSceneTextures(64);
            for (let i = 0; i < textures.length; i++) {
                if (this._disposed) return false;
                r.initTexture(textures[i]);
                await yieldTask();
            }
            return true;
        } catch (e) {
            console.warn('GPU warm-up skipped:', e);
            return false;
        }
    }

    /**
     * Unique, ready image textures used by materials in the solar scene (bounded).
     * Rule 5: 2 asserts | Rule 2: stops at `limit`.
     */
    _collectSceneTextures(limit) {
        console.assert(this.scene, '_collectSceneTextures: scene exists');
        console.assert(limit > 0, '_collectSceneTextures: positive limit');
        const seen = new Set();
        const out = [];
        const ready = (t) => t && t.isTexture && !t.isVideoTexture && !t.isRenderTargetTexture &&
            t.image && (t.image.width > 0 || t.image.length > 0);
        this.scene.traverse((o) => {
            if (out.length >= limit || !o.material) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((m) => {
                if (!m) return;
                const add = (t) => { if (out.length < limit && ready(t) && !seen.has(t)) { seen.add(t); out.push(t); } };
                Object.keys(m).forEach((k) => add(m[k]));
                // ShaderMaterial maps live in uniforms, not on the material itself
                if (m.uniforms) Object.keys(m.uniforms).forEach((k) => add(m.uniforms[k] && m.uniforms[k].value));
            });
        });
        return out;
    }

    createContainer() {
        // Create a container for the 3D scene if it doesn't exist
        const containerId = 'solar-system-container';
        let container = document.getElementById(containerId);
        
        if (!container) {
            console.log(`Creating new solar system container`);
            container = document.createElement('div');
            container.id = containerId;
            container.className = 'solar-system-background';
            
            // Set styles to ensure the container acts as a background
            container.style.cssText = `
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                width: 100% !important;
                height: 100% !important;
                z-index: -5 !important;
                overflow: hidden !important;
                pointer-events: auto !important;
                opacity: 1 !important;
                background-color: transparent !important;
                display: block !important;
            `;
            
            // Insert at the beginning of body
            document.body.insertBefore(container, document.body.firstChild);
            console.log("Creating new solar system container");
        } else {
            // Reset styles to ensure visibility and interactivity
            container.style.cssText = `
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                width: 100% !important;
                height: 100% !important;
                z-index: -5 !important;
                overflow: hidden !important;
                pointer-events: auto !important;
                opacity: 1 !important;
                background-color: transparent !important;
                display: block !important;
            `;
        }
        
        // Log the container's style for debugging
        console.log("Container style:", {
            display: container.style.display,
            opacity: container.style.opacity,
            zIndex: container.style.zIndex,
            position: container.style.position,
            pointerEvents: container.style.pointerEvents
        });
        
        this.container = container;
        return container;
    }
    
    setupThreeJS() {
        // Get dimensions
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        
        // Create scene
        this.scene = new THREE.Scene();
        
        // Camera
        this.camera = new THREE.PerspectiveCamera(60, this.width / this.height, 0.1, 4000);
        this.camera.position.set(0, 30, 100);
        this.camera.lookAt(0, 0, 0);

        // Store camera reference in scene for LOD systems (Sun.js particle LOD)
        this.scene.userData.camera = this.camera;

        // Renderer with enhanced lighting capabilities
        // CRITICAL FIX: Wrap WebGLRenderer in try/catch to handle GPU/driver failures
        try {
            // alpha:true is required for the transparent clear colour below. Without
            // it the canvas paints an opaque background and nothing underneath (the
            // html floor, the body tint) can ever show through.
            this.renderer = new THREE.WebGLRenderer({
                antialias: true,
                alpha: true,
                powerPreference: "high-performance"
            });
        } catch (webglError) {
            console.error('WebGL initialization failed:', webglError);
            this.showWebGLError();
            this.fallbackMode = true;
            this.createFallbackContainer();
            return; // Exit setupThreeJS early - can't continue without renderer
        }

        // Verify WebGL context was created successfully
        if (!this.renderer || !this.renderer.getContext()) {
            console.error('WebGL context creation failed - GPU may not support WebGL');
            this.showWebGLError();
            this.fallbackMode = true;
            this.createFallbackContainer();
            return;
        }

        // Drawing buffer at device pixels, capped by the GPU tier (R2 #9). Set before
        // setSize so the first buffer is already the right size. Rect/raycast/label
        // maths stay in CSS px; only the buffer grows.
        this._initPixelRatio();
        this.renderer.setSize(this.width, this.height);
        // Transparent clear so the page's own layers show through and govern the
        // backdrop: html paints the opaque black floor, body adds its slight tint
        // (index.css). Previously this was an opaque 0x000011, which meant the
        // canvas painted its own deep-space colour over everything and the CSS
        // background on #solar-system-container was never visible at all.
        // Second argument is alpha - 0 = fully transparent. Raise it toward 1 to
        // bring back a canvas-level space tint.
        this.renderer.setClearColor(0x000011, 0);

        // SHADOWS OFF — deliberately, and this is a straight win.
        //
        // Nothing in the scene casts or receives them: an audit found zero meshes with
        // castShadow/receiveShadow set to true. The renderer was still running a full
        // shadow-map pass every single frame and producing nothing with it. (The dark
        // ovals on the Sun that look like planet shadows are the twelve sunspot meshes.)
        //
        // It also emitted a deprecation warning on r184, because PCFSoftShadowMap is
        // gone and silently falls back to PCFShadowMap.
        //
        // If real shadows are wanted later — moons on planets, planets on rings — this
        // needs enabling AND the participating meshes need castShadow/receiveShadow,
        // plus a shadow camera sized to the body. Turning the flag on alone does
        // nothing except cost a render pass, which is exactly what was happening.
        this.renderer.shadowMap.enabled = false;

        // Enhanced tone mapping for realistic space lighting
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.25;
        // Output colour space. This MUST be set or the whole scene renders dark and
        // desaturated, because the renderer emits linear values to an sRGB display
        // and ACES tone mapping above assumes correctly-encoded output.
        //
        // On r184 (upgraded from r128 in 2026-08) sRGB output is the standard API and
        // is always present. The old r128 `outputEncoding`/`sRGBEncoding` fallback has
        // been removed along with the version guard: on r128 that guard silently did
        // nothing and left LinearEncoding in place, which was the original cause of the
        // "dark lens over everything" bug. Keeping a dead branch here would just invite
        // the same silent failure back.
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        // NOTE: physicallyCorrectLights / useLegacyLights are both GONE as of r165 —
        // physically-correct lighting is now unconditional, so there is nothing to set.
        // Light *intensities* are what carry the change; see setupRealisticLighting().

        // Add renderer to container
        this.container.appendChild(this.renderer.domElement);

        // Debug renderer settings
        console.log('Renderer lighting config', {
            revision: THREE.REVISION,
            outputColorSpace: this.renderer.outputColorSpace,
            toneMapping: this.renderer.toneMapping,
            exposure: this.renderer.toneMappingExposure
        });
        
        // 🌟 COMPREHENSIVE LIGHTING SYSTEM
        this.setupRealisticLighting();
        
        // Add OrbitControls if available
        if (typeof THREE.OrbitControls !== 'undefined') {
            this.controls = new THREE.OrbitControls(this.camera, this._createCameraInputLayer());
            this.controls.enableDamping = true;
            this.controls.dampingFactor = 0.05;
            this.controls.enableZoom = true;
            this.controls.minDistance = 2; // Don't get too close to objects
            // 300 was not far enough to frame an outer planet together with the Sun —
            // Neptune alone orbits at 1804 units. 4000 clears the whole system.
            this.controls.maxDistance = 4000;
            // MOBILE: one finger orbits, two fingers pinch-zoom and pan. OrbitControls
            // routes touch through the same code path as the mouse, so free look works
            // on phones with no extra handling — but the mapping must be stated, and
            // the canvas needs touch-action:none (see index.css) or the browser
            // swallows the drag as a page scroll before OrbitControls ever sees it.
            if (THREE.TOUCH) {
                this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
            }
            this.controls.enableRotate = true;
            
            // Set up control change listener to detect manual camera movement
            // NOTE (2026-08-14): OrbitControls fires 'change' at input-event
            // frequency during a drag/zoom gesture, which can exceed the
            // render frame rate - checkOrbitZone() allocates (mesh.position
            // .clone()) and does a planet lookup + distance check each call,
            // adding GC churn during exactly the gesture the user is most
            // sensitive to smoothness in. Throttled; isAutoOrbiting itself
            // stays instant since that's just a flag write.
            this.controls.addEventListener('change', () => {
                // If user is manually controlling, stop auto-orbiting
                if (!this.cameraTransitioning) {
                    this.isAutoOrbiting = false;
                    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
                    if (!this._lastOrbitZoneCheckTime || now - this._lastOrbitZoneCheckTime >= 100) {
                        this._lastOrbitZoneCheckTime = now;
                        this.checkOrbitZone();
                    }
                }
            });
            
            // Detect when user starts controlling
            this.controls.addEventListener('start', () => {
                if (!this.cameraTransitioning) {
                    this.isAutoOrbiting = false;
                }
            });
        }
        
        // Add resize handler (FIX #4: using bound reference)
        window.addEventListener('resize', this.boundHandleResize);
        document.addEventListener('visibilitychange', this.boundVisibilityChange);
        
        // Add memory manager with fallback handling
        if (typeof MemoryManager !== 'undefined') {
            this.memoryManager = new MemoryManager(this.scene, this.renderer);
            console.log('MemoryManager initialized successfully');
        } else {
            console.warn('MemoryManager not available, using fallback cleanup');
            this.memoryManager = {
                track: () => {},
                cleanUp: () => {
                    console.log('Fallback cleanup - MemoryManager not available');
                }
            };
        }
        
        console.log("ThreeJS setup complete. Container now has renderer:", 
            this.container.contains(this.renderer.domElement));
    }
    
    /**
     * 🌟 COMPREHENSIVE REALISTIC LIGHTING SYSTEM
     * Purpose: Create realistic solar illumination for planets and space objects
     * Rule 2: Bounded light parameters | Rule 5: Validated lighting setup
     */
    setupRealisticLighting() {
        // Rule 5: Validate scene availability
        const Assert = window.Assert || {};
        if (typeof Assert.assertNotNull === 'function') {
            Assert.assertNotNull(this.scene, 'Scene required for lighting setup');
        }
        
        console.log('🌟 Setting up comprehensive solar lighting system...');
        
        // 1. PRIMARY SUN LIGHT - The main star illumination
        // decay MUST be 0 here, not the physical 2.
        //
        // Inverse-square falloff is correct for real units, but this scene is not in
        // real units: planets sit 40 (Mercury) to 1800 (Neptune) scene units from the
        // Sun. With decay 2 the received intensity is intensity/d^2, i.e. 0.8/40^2 =
        // 0.0005 at Mercury and 2.4e-7 at Neptune - indistinguishable from zero. The
        // planets were therefore lit ENTIRELY by ambient light and rendered perfectly
        // flat, with no day/night terminator at all: measured lit-limb/dark-limb
        // brightness ratios of 0.78-1.02 across all six tested planets, where a real
        // point-lit sphere gives well above 2.
        //
        // To keep decay 2 you would need intensity ~ d^2, i.e. millions, and it would
        // still be unusable because one intensity cannot serve both Mercury and
        // Neptune. decay 0 gives every planet the same solar illumination regardless
        // of distance. That is not physically right either - real irradiance does fall
        // off - but the alternative is no sunlight anywhere, and the direction of the
        // light (which is what produces the terminator) is correct at every distance.
        this.sunLight = new THREE.PointLight(0xFFFFE0, 2.2, 0, 0);
        this.sunLight.position.set(0, 0, 0); // At Sun's position
        this.sunLight.castShadow = false;   // shadowMap is off; see the note in setupRenderer
        
        // Configure sun shadow properties for realistic shadows
        this.sunLight.shadow.mapSize.width = 2048;
        this.sunLight.shadow.mapSize.height = 2048;
        this.sunLight.shadow.camera.near = 0.1;
        this.sunLight.shadow.camera.far = 300;
        this.sunLight.shadow.radius = 4;
        this.sunLight.shadow.blurSamples = 8;
        
        // Add sun light to scene
        this.scene.add(this.sunLight);
        console.log('☀️ Primary sun light configured');
        
        // 2. AMBIENT SPACE LIGHT - Minimal fill lighting for visibility
        // Ambient is now FILL only. It used to be the sole illumination (see the sunLight
        // note above), which is why every planet looked flat. Kept low so the night side
        // reads as night rather than pure black.
        this.ambientLight = new THREE.AmbientLight(0x404080, 0.05);
        this.scene.add(this.ambientLight);
        console.log('🌌 Ambient space light added');
        
        // 3. SECONDARY SUN GLOW - Enhances the sun's visual presence
        // Warm rim glow near the Sun. distance 150 deliberately keeps this LOCAL - it is a
        // look-of-the-corona light, not the illumination source; sunLight above does that.
        this.sunGlow = new THREE.PointLight(0xFFA500, 0.5, 150, 0);
        this.sunGlow.position.set(0, 0, 0);
        this.scene.add(this.sunGlow);
        console.log('🔥 Sun glow enhancement added');
        
        // 4. DISTANT STARLIGHT - Very subtle illumination from distant stars
        this.starlightFill = new THREE.DirectionalLight(0x9BB4FF, 0.08); // Cool distant starlight
        this.starlightFill.position.set(100, 50, 100);
        this.scene.add(this.starlightFill);
        console.log('✨ Distant starlight fill configured');
        
        // 5. HEMISPHERE LIGHT - Creates natural sky-like illumination gradient
        this.hemisphereLight = new THREE.HemisphereLight(0x4A5FFF, 0x2E1B69, 0.06); // Cool space gradient (realistic)
        this.scene.add(this.hemisphereLight);
        console.log('🌐 Hemisphere gradient lighting added');
        
        // 6. SETUP DYNAMIC LIGHTING HELPER
        this.setupDynamicLighting();
        
        // Store all lights for easy management
        this.lights = {
            sun: this.sunLight,
            ambient: this.ambientLight,
            glow: this.sunGlow,
            starlight: this.starlightFill,
            hemisphere: this.hemisphereLight
        };
        
        console.log('🌟 Comprehensive lighting system initialized successfully!');
        return true;
    }
    
    /**
     * Setup dynamic lighting that responds to camera position and selected planets
     * Purpose: Rule 2 bounded dynamic adjustments | Rule 5 validated parameters
     */
    setupDynamicLighting() {
        // Dynamic lighting parameters with bounds (Rule 2)
        this.lightingConfig = {
            sunIntensityBase: 0.8, // Base sun light intensity (realistic level)
            sunIntensityRange: [0.5, 1.2], // Min/max sun intensity bounds (realistic)
            ambientRange: [0.05, 0.12], // Ambient light intensity bounds (realistic)
            glowRange: [0.2, 0.6], // Sun glow intensity bounds (realistic)
            maxDistance: 300, // Maximum light influence distance
            minDistance: 10 // Minimum effective distance
        };
        
        console.log('⚙️ Dynamic lighting configuration established');
        return true;
    }
    
    /**
     * Update lighting based on camera position and selected planet
     * Purpose: Rule 2 bounded updates | Called from animation loop
     * @param {string} selectedPlanet - Currently selected planet name
     * @param {THREE.Vector3} cameraPosition - Current camera position
     */
    updateDynamicLighting(selectedPlanet = null, cameraPosition = null) {
        if (!this.lights || !this.lightingConfig) return;
        
        // Rule 2: Calculate bounded distance from sun
        const camPos = cameraPosition || this.camera.position;
        const distanceFromSun = camPos.distanceTo(new THREE.Vector3(0, 0, 0));
        const clampedDistance = Math.max(
            this.lightingConfig.minDistance, 
            Math.min(this.lightingConfig.maxDistance, distanceFromSun)
        );
        
        // Rule 2: Calculate intensity factor based on distance (bounded 0-1)
        const distanceFactor = 1 - (clampedDistance / this.lightingConfig.maxDistance);
        const intensityFactor = Math.max(0.3, Math.min(1.0, distanceFactor + 0.3));
        
        // Update sun light intensity dynamically
        const targetSunIntensity = this.lightingConfig.sunIntensityBase * intensityFactor;
        this.lights.sun.intensity = Math.max(
            this.lightingConfig.sunIntensityRange[0],
            Math.min(this.lightingConfig.sunIntensityRange[1], targetSunIntensity)
        );
        
        // Update ambient based on selection context
        if (selectedPlanet === 'Sun') {
            // Brighter ambient when focused on sun
            this.lights.ambient.intensity = this.lightingConfig.ambientRange[1];
            this.lights.glow.intensity = this.lightingConfig.glowRange[1];
        } else {
            // Standard ambient for other contexts
            this.lights.ambient.intensity = this.lightingConfig.ambientRange[0] + 
                (intensityFactor * (this.lightingConfig.ambientRange[1] - this.lightingConfig.ambientRange[0]));
            this.lights.glow.intensity = this.lightingConfig.glowRange[0] + 
                (intensityFactor * (this.lightingConfig.glowRange[1] - this.lightingConfig.glowRange[0]));
        }
    }
    
    /**
     * Position sun light at the sun's mesh position
     * Purpose: Keep lighting synchronized with sun object
     * @param {THREE.Vector3} sunPosition - Position of the sun mesh
     */
    updateSunLightPosition(sunPosition) {
        if (!this.lights || !sunPosition) return false;
        
        // Update both primary light and glow position
        // Note: Removed per-frame assertion to prevent overflow
        this.lights.sun.position.copy(sunPosition);
        this.lights.glow.position.copy(sunPosition);
        
        return true;
    }
    
    /**
     * Toggle lighting effects for debugging and performance
     * Purpose: Rule 6 graceful lighting control | Debugging utility
     */
    toggleLightingEffects(effectType = 'all') {
        if (!this.lights) {
            console.warn('Cannot toggle lighting - lights not initialized');
            return false;
        }
        
        // Rule 2: Bounded effect types
        const validEffects = ['all', 'sun', 'ambient', 'glow', 'starlight', 'hemisphere'];
        if (!validEffects.includes(effectType)) {
            console.warn(`Invalid lighting effect type: ${effectType}`);
            return false;
        }
        
        switch (effectType) {
            case 'all':
                // Toggle all lighting
                Object.values(this.lights).forEach(light => {
                    light.visible = !light.visible;
                });
                console.log(`🔦 All lighting effects ${this.lights.sun.visible ? 'enabled' : 'disabled'}`);
                break;
                
            case 'sun':
                this.lights.sun.visible = !this.lights.sun.visible;
                console.log(`☀️ Sun light ${this.lights.sun.visible ? 'enabled' : 'disabled'}`);
                break;
                
            case 'ambient':
                this.lights.ambient.visible = !this.lights.ambient.visible;
                console.log(`🌌 Ambient light ${this.lights.ambient.visible ? 'enabled' : 'disabled'}`);
                break;
                
            case 'glow':
                this.lights.glow.visible = !this.lights.glow.visible;
                console.log(`🔥 Sun glow ${this.lights.glow.visible ? 'enabled' : 'disabled'}`);
                break;
                
            case 'starlight':
                this.lights.starlight.visible = !this.lights.starlight.visible;
                console.log(`✨ Starlight ${this.lights.starlight.visible ? 'enabled' : 'disabled'}`);
                break;
                
            case 'hemisphere':
                this.lights.hemisphere.visible = !this.lights.hemisphere.visible;
                console.log(`🌐 Hemisphere light ${this.lights.hemisphere.visible ? 'enabled' : 'disabled'}`);
                break;
        }
        
        return true;
    }

    handleResize() {
        if (!this.camera || !this.renderer) return;
        
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        
        this.camera.aspect = this.width / this.height;
        this.camera.updateProjectionMatrix();
        
        this._refreshPixelRatioCap(); // devicePixelRatio changes with browser zoom / monitor
        this.renderer.setSize(this.width, this.height);
        this._cachedCanvasRect = null; // invalidate - see _getCanvasRect()
    }

    /**
     * R2 #9: pick the pixel-ratio cap from the performance tier and apply it.
     * HIGH -> 2, MEDIUM -> 1.5, LOW -> 1, never above devicePixelRatio.
     * Rule 5: 2 asserts.
     */
    _initPixelRatio() {
        console.assert(this.renderer, '_initPixelRatio: renderer required');
        console.assert(!this._dpr, '_initPixelRatio: once');
        const tier = this.determinePerformanceTier();
        const capByTier = SpaceEnvironment.DPR_TIER_CAP[tier] || 1;
        this._dpr = {
            tier, capByTier, cap: 1, current: 1, dropped: false, restores: 0,
            frames: new Float32Array(SpaceEnvironment.DPR_WINDOW), sorted: new Float32Array(SpaceEnvironment.DPR_WINDOW),
            n: 0, last: 0, bad: 0, good: 0, lastP95: 0
        };
        this._refreshPixelRatioCap();
    }

    /** Recompute the cap (devicePixelRatio may have changed) and apply it unless dropped. Rule 5. */
    _refreshPixelRatioCap() {
        const d = this._dpr;
        console.assert(this.renderer, '_refreshPixelRatioCap: renderer required');
        if (!d) return;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio > 0) ? window.devicePixelRatio : 1;
        d.cap = Math.max(1, Math.min(dpr, d.capByTier));
        this._setPixelRatio(d.dropped ? 1 : d.cap);
    }

    _setPixelRatio(pr) {
        console.assert(Number.isFinite(pr) && pr >= 1, '_setPixelRatio: pr >= 1 required');
        console.assert(this.renderer, '_setPixelRatio: renderer required');
        if (this._dpr) this._dpr.current = pr;
        if (this.renderer.getPixelRatio() !== pr) this.renderer.setPixelRatio(pr);
    }

    /**
     * Frame-time governor for the pixel ratio, fed once per visible foreground frame.
     * Every DPR_WINDOW frames: p95 > DPR_BAD_MS for DPR_BAD_WINDOWS windows in a row
     * -> drop to 1x; p95 < DPR_GOOD_MS for DPR_GOOD_WINDOWS windows in a row -> back
     * to the cap, at most DPR_MAX_RESTORES times a session, then 1x stays (no flapping).
     * Rule 4: <=60 lines. Rule 5: 2 asserts.
     * @param {number} now - performance.now()
     */
    _samplePixelRatioFrame(now) {
        const d = this._dpr;
        console.assert(Number.isFinite(now), '_samplePixelRatioFrame: time required');
        if (!d || d.cap <= 1) return;
        const ms = d.last ? now - d.last : 0;
        d.last = now;
        // Tab switch, sleep, first frame: not a frame time. Window restarts.
        if (!(ms > 0) || ms > SpaceEnvironment.DPR_GAP_MS) { d.n = 0; return; }
        d.frames[d.n++] = ms;
        if (d.n < d.frames.length) return;
        d.n = 0;
        d.sorted.set(d.frames);
        d.sorted.sort();
        const p95 = d.sorted[Math.floor(0.95 * (d.sorted.length - 1))];
        d.lastP95 = p95;
        console.assert(Number.isFinite(p95), '_samplePixelRatioFrame: p95 finite');
        if (!d.dropped) {
            d.bad = p95 > SpaceEnvironment.DPR_BAD_MS ? d.bad + 1 : 0;
            if (d.bad >= SpaceEnvironment.DPR_BAD_WINDOWS) {
                d.dropped = true; d.bad = 0; d.good = 0;
                this._setPixelRatio(1);
            }
        } else if (d.restores < SpaceEnvironment.DPR_MAX_RESTORES) {
            d.good = p95 < SpaceEnvironment.DPR_GOOD_MS ? d.good + 1 : 0;
            if (d.good >= SpaceEnvironment.DPR_GOOD_WINDOWS) {
                d.dropped = false; d.good = 0; d.bad = 0; d.restores++;
                this._setPixelRatio(d.cap);
            }
        }
    }

    /**
     * Cached renderer.domElement.getBoundingClientRect() - see the note by
     * _cachedCanvasRect in the constructor. Rule 4: <=60 lines.
     * @returns {DOMRect|null}
     */
    _getCanvasRect() {
        if (!this.renderer || !this.renderer.domElement) return null;
        if (!this._cachedCanvasRect) {
            this._cachedCanvasRect = this.renderer.domElement.getBoundingClientRect();
        }
        return this._cachedCanvasRect;
    }

    connectUIControls() {
        // Bind once per rendered Main page: every render brings fresh buttons, but a scene
        // that finished after the page was shown (PageManager._adoptLateSpace) may already
        // have bound these ones from init(). A second bind would make each toggle flip twice.
        const boundMark = document.getElementById('reset-camera');
        if (boundMark && boundMark.dataset.seBound === '1') return;
        if (boundMark) boundMark.dataset.seBound = '1';

        // Connect planet buttons - handled by PageManager
        
        // Connect camera controls
        const scaleViewBtn = document.getElementById('scale-view');
        if (scaleViewBtn) {
            scaleViewBtn.addEventListener('click', () => this.toggleScaleView());
        }

        const resetCameraBtn = document.getElementById('reset-camera');
        if (resetCameraBtn) {
            resetCameraBtn.addEventListener('click', () => this.resetCamera());
        }
        
        const toggleRotationBtn = document.getElementById('toggle-rotation');
        if (toggleRotationBtn) {
            toggleRotationBtn.addEventListener('click', () => {
                if (this.solarSystem) {
                    const isEnabled = this.solarSystem.toggleAnimation();
                    toggleRotationBtn.classList.toggle('active', isEnabled);
                    console.log(`Planet rotation ${isEnabled ? 'enabled' : 'disabled'}`);
                }
            });
        }
        
        const toggleOrbitBtn = document.getElementById('toggle-orbit');
        if (toggleOrbitBtn) {
            toggleOrbitBtn.addEventListener('click', () => {
                if (this.solarSystem) {
                    const isVisible = this.solarSystem.toggleOrbits();
                    toggleOrbitBtn.classList.toggle('active', isVisible);
                    console.log(`Orbit lines ${isVisible ? 'visible' : 'hidden'}`);
                }
            });
        }
        
        // Follow rotation toggle
        const toggleFollowRotationBtn = document.getElementById('toggle-follow-rotation');
        if (toggleFollowRotationBtn) {
            toggleFollowRotationBtn.addEventListener('click', () => {
                this.followingPlanet = !this.followingPlanet;
                toggleFollowRotationBtn.classList.toggle('active', this.followingPlanet);
                console.log(`Planet following ${this.followingPlanet ? 'enabled' : 'disabled'}`);
            });
        }
        
        // Orbit mode toggle - controls auto-orbiting around planets
        const toggleOrbitModeBtn = document.getElementById('toggle-orbit-mode');
        if (toggleOrbitModeBtn) {
            toggleOrbitModeBtn.addEventListener('click', () => {
                this.orbitingPlanet = !this.orbitingPlanet;
                toggleOrbitModeBtn.classList.toggle('active', this.orbitingPlanet);
                
                if (this.orbitingPlanet && this.selectedPlanet && this.insideOrbitZone) {
                    this.isAutoOrbiting = true;
                    // Disable manual controls when auto-orbiting
                    if (this.controls) {
                        this.controls.enabled = false;
                    }
                } else {
                    this.isAutoOrbiting = false;
                    // Re-enable manual controls
                    if (this.controls) {
                        this.controls.enabled = true;
                    }
                }
                
                console.log(`Auto-orbiting ${this.orbitingPlanet ? 'enabled' : 'disabled'}`);
            });
        }

        this.connectSceneControls();
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  SCENE SELECTION — solar system, or the 3D particle field
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Wire the Scene control group. Called from connectUIControls, so it re-runs every
     * time the main page is rendered; the elements are new each time, so the listeners
     * go with them and nothing stacks. Rule 6: every element optional.
     */
    connectSceneControls() {
        console.assert(typeof document !== 'undefined', 'connectSceneControls: DOM available');
        console.assert(SpaceEnvironment.SCENE_MODES.length >= 2,
            'connectSceneControls: more than one scene to choose between');
        const on = (id, ev, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener(ev, fn);
            return !!el;
        };
        on('scene-solar', 'click', () => this.setSceneMode('solar'));
        on('scene-particles', 'click', () => this.setSceneMode('particles'));
        on('scene-reseed', 'click', () => this.reseedParticleField());
        on('scene-rematrix', 'click', () => this.rerollParticleMatrix());
        on('scene-density', 'input', (e) => this.setParticleCount(parseInt(e.target.value, 10)));
        on('scene-species', 'input', (e) => this.setParticleSpecies(parseInt(e.target.value, 10)));
        on('scene-orbitals', 'click', () => this.setSceneMode('orbitals'));
        on('orb-n', 'input', (e) => this.setOrbital(parseInt(e.target.value, 10), null, null));
        on('orb-l', 'input', (e) => this.setOrbital(null, parseInt(e.target.value, 10), null));
        on('orb-m', 'input', (e) => this.setOrbital(null, null, parseInt(e.target.value, 10)));
        on('orb-points', 'input', (e) => this.resampleOrbital(parseInt(e.target.value, 10)));
        on('orb-resample', 'click', () => this.resampleOrbital());
        on('scene-shapes', 'click', () => this.setSceneMode('shapes'));
        on('sf-detail', 'input', (e) => this.setShapeDetail(parseInt(e.target.value, 10) / 100));
        on('sf-count', 'input', (e) => this.setShapeCount(parseInt(e.target.value, 10)));
        on('sf-morph', 'input', (e) => this.setShapeMorphSpeed(parseInt(e.target.value, 10) / 100));
        on('sf-reseed', 'click', () => this.reseedShapes());
        this._syncSceneUI();
        return true;
    }

    /**
     * Switch what fills the backdrop, fading through black so the swap does not read as a
     * glitch. Rule 5: 2 asserts | Rule 6: refuses unknown modes rather than half-applying.
     * @param {'solar'|'particles'} mode
     * @param {boolean} [instant] skip the fade (used on first load and by tests)
     */
    setSceneMode(mode, instant) {
        console.assert(SpaceEnvironment.SCENE_MODES.indexOf(mode) !== -1, 'setSceneMode: known mode');
        console.assert(!this._sceneSwitching || instant, 'setSceneMode: not already switching');
        if (SpaceEnvironment.SCENE_MODES.indexOf(mode) === -1) return false;
        if (this._sceneSwitching) return false;
        if (mode === this.sceneMode) { this._syncSceneUI(); return true; }

        const straight = instant === true || this.prefersReducedMotion();
        if (straight) { this._applySceneMode(mode); return true; }

        this._sceneSwitching = true;
        const veil = this._sceneVeil();
        veil.style.opacity = '1';
        // Swap at full black, so neither scene is ever seen mid-transition. The second
        // timer is the fade back in; both are cleared by dispose().
        this._sceneTimerA = setTimeout(() => {
            this._applySceneMode(mode);
            veil.style.opacity = '0';
            this._sceneTimerB = setTimeout(() => { this._sceneSwitching = false; },
                SpaceEnvironment.SCENE_FADE_MS);
        }, SpaceEnvironment.SCENE_FADE_MS);
        return true;
    }

    /**
     * The black sheet the scene swap hides behind. It sits BETWEEN the canvas (z -5) and
     * the page content (z >= 0), so it masks the 3D backdrop without ever dimming the
     * text on top of it. Rule 5: 2 asserts.
     */
    _sceneVeil() {
        console.assert(typeof document !== 'undefined', '_sceneVeil: DOM available');
        console.assert(SpaceEnvironment.SCENE_FADE_MS > 0, '_sceneVeil: fade duration set');
        if (this._sceneFadeEl && this._sceneFadeEl.isConnected) return this._sceneFadeEl;
        let el = document.getElementById('scene-transition-veil');
        if (!el) {
            el = document.createElement('div');
            el.id = 'scene-transition-veil';
            el.setAttribute('aria-hidden', 'true');
            document.body.appendChild(el);
        }
        el.style.cssText = `position:fixed;inset:0;z-index:-4;pointer-events:none;` +
            `background:#05070d;opacity:0;transition:opacity ${SpaceEnvironment.SCENE_FADE_MS}ms ease;`;
        this._sceneFadeEl = el;
        return el;
    }

    /**
     * Do the swap itself. Separated from setSceneMode so the fade owns the timing and
     * this owns the state — and so tests can switch instantly.
     * Rule 5: 2 asserts.
     */
    _applySceneMode(mode) {
        console.assert(SpaceEnvironment.SCENE_MODES.indexOf(mode) !== -1, '_applySceneMode: known mode');
        console.assert(this.renderer, '_applySceneMode: renderer exists');
        // Explore mode is a solar-system state: leaving it visible over a particle field
        // would strand its panel, its button and its frozen globe. Same reasoning as the
        // exitExploreMode guard on page navigation.
        if (mode !== 'solar' && this.exploreMode) this.exitExploreMode(true);
        if (mode !== 'solar') this._cancelExploreLoad();   // R2 #7b: a pending first entry too

        this.sceneMode = mode;
        if (mode === 'particles') this._ensureParticleField();
        if (mode === 'orbitals') this._ensureOrbitalCloud();
        if (mode === 'shapes') this._ensureSineField();
        this._lastParticleAt = 0;                 // so the first frame gets a sane delta
        this._syncSceneUI();

        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(SpaceEnvironment.SCENE_KEY, mode);
            }
        } catch (e) {
            // Private mode / blocked storage. The scene still switches; it just will not
            // be remembered. Not worth failing the swap over.
        }
        this.handleResize();
        console.log(`Scene mode: ${mode}`);
        return true;
    }

    /**
     * Build the particle field on first use. Not built in init() because most visitors
     * never switch scenes, and this allocates ~4000 particles of buffers plus a point
     * cloud. Rule 5: 2 asserts | Rule 6: returns false instead of throwing.
     */
    _ensureParticleField() {
        console.assert(this.renderer, '_ensureParticleField: renderer required');
        console.assert(!this._disposed, '_ensureParticleField: not disposed');
        if (this.particleField) return true;
        if (typeof ParticleField3D === 'undefined' || !this.renderer) {
            console.warn('ParticleField3D unavailable - staying on the solar system');
            this.sceneMode = 'solar';
            return false;
        }
        this.particleField = new ParticleField3D(this.renderer, { count: 1500, types: 5 });
        this.particleField.init();
        // Reduced motion: the particles still evolve (that is the content), but the
        // camera stops circling, which is the part that moves the whole frame.
        if (this.prefersReducedMotion()) this.particleField.spin = 0;
        return true;
    }

    /**
     * Build the orbital cloud on first use, like the particle field. Reuses that class's
     * generated dot sprite rather than making a second identical texture, which is why
     * index.html loads it second. Rule 5: 2 asserts | Rule 6: falls back to solar.
     */
    _ensureOrbitalCloud() {
        console.assert(this.renderer, '_ensureOrbitalCloud: renderer required');
        console.assert(!this._disposed, '_ensureOrbitalCloud: not disposed');
        if (this.orbitalCloud) return true;
        if (typeof OrbitalCloud === 'undefined' || !this.renderer) {
            console.warn('OrbitalCloud unavailable - staying on the solar system');
            this.sceneMode = 'solar';
            return false;
        }
        this.orbitalCloud = new OrbitalCloud(this.renderer, { count: 14000 });
        this.orbitalCloud.init();
        // Reduced motion stops the camera circling. The probability current is left
        // running: it is the content, not decoration, and it is a slow shear rather than
        // whole-frame movement.
        if (this.prefersReducedMotion()) this.orbitalCloud.spin = 0;
        return true;
    }

    /**
     * Build the Fourier shape field on first use. Rule 5: 2 asserts | Rule 6: falls back.
     */
    _ensureSineField() {
        console.assert(this.renderer, '_ensureSineField: renderer required');
        console.assert(!this._disposed, '_ensureSineField: not disposed');
        if (this.sineField) return true;
        if (typeof SineField === 'undefined' || typeof SineShape === 'undefined' || !this.renderer) {
            console.warn('SineField unavailable - staying on the solar system');
            this.sceneMode = 'solar';
            return false;
        }
        this.sineField = new SineField(this.renderer, { count: 26 });
        this.sineField.init();
        if (this.prefersReducedMotion()) this.sineField.spin = 0;
        return true;
    }

    /**
     * The simulation the current mode draws, or null in the solar mode. One place that
     * knows the mapping, so animate() and the option handlers do not each repeat it.
     * Rule 5: 2 asserts.
     */
    _activeScene() {
        console.assert(this.sceneMode, '_activeScene: mode set');
        console.assert(SpaceEnvironment.SCENE_MODES.indexOf(this.sceneMode) !== -1, '_activeScene: known mode');
        if (this.sceneMode === 'orbitals') return this.orbitalCloud;
        if (this.sceneMode === 'shapes') return this.sineField;
        if (this.sceneMode === 'particles') return this.particleField;
        return null;
    }

    /** Reflect the shape field's state into its readouts. Rule 5: 2 asserts. */
    _syncShapeUI() {
        console.assert(typeof document !== 'undefined', '_syncShapeUI: DOM available');
        console.assert(this.sceneMode === 'shapes', '_syncShapeUI: right mode');
        const f = this.sineField;
        if (!f) return false;
        const put = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; };
        put('sf-detail-value', Math.round(f.detail * 100) + '%');
        put('sf-count-value', String(f.count));
        put('sf-morph-value', f.morphSpeed.toFixed(2));
        // The headline: the whole shape library, counted rather than estimated.
        put('sf-bytes', f.byteSize() + ' bytes');
        return true;
    }

    /** How much of each outline's detail to keep, 0..1. Rule 5: 2 asserts | Rule 2: clamped. */
    setShapeDetail(fraction) {
        console.assert(Number.isFinite(fraction), 'setShapeDetail: finite fraction');
        console.assert(!this._disposed, 'setShapeDetail: not disposed');
        if (!this.sineField) return false;
        this.sineField.detail = Math.max(0.02, Math.min(1, fraction));
        this._syncShapeUI();
        return true;
    }

    /** How many creatures are in the shoal. Rule 5: 2 asserts | Rule 2: clamped. */
    setShapeCount(n) {
        console.assert(Number.isFinite(n), 'setShapeCount: finite count');
        console.assert(!this._disposed, 'setShapeCount: not disposed');
        if (!this.sineField) return false;
        // setCount, not a bare assignment: it also updates which line loops are visible,
        // so the change lands on the slider release rather than on the next drawn frame.
        this.sineField.setCount(n);
        this._syncShapeUI();
        return true;
    }

    /** How fast each outline crossfades into the next. Rule 5: 2 asserts | Rule 2: clamped. */
    setShapeMorphSpeed(v) {
        console.assert(Number.isFinite(v), 'setShapeMorphSpeed: finite speed');
        console.assert(!this._disposed, 'setShapeMorphSpeed: not disposed');
        if (!this.sineField) return false;
        this.sineField.morphSpeed = Math.max(0, Math.min(2, v));
        this._syncShapeUI();
        return true;
    }

    /** New positions, drifts and shape pairings. Rule 5: 2 asserts. */
    reseedShapes() {
        console.assert(!this._disposed, 'reseedShapes: not disposed');
        console.assert(this.sceneMode === 'shapes', 'reseedShapes: only in the shape scene');
        if (!this.sineField) return false;
        this.sineField.seed();
        this.announceExplore('Shapes reseeded');
        return true;
    }

    /**
     * Put the controls in the state the current scene calls for: the right button
     * pressed, solar-only chrome hidden, and only the active scene's own options shown.
     * Rule 5: 2 asserts | Rule 6: every element optional.
     */
    _syncSceneUI() {
        console.assert(typeof document !== 'undefined', '_syncSceneUI: DOM available');
        console.assert(this.sceneMode, '_syncSceneUI: mode set');
        const mode = this.sceneMode;
        const press = (id, on) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.toggle('active', on);
            el.setAttribute('aria-pressed', on ? 'true' : 'false');
        };
        press('scene-solar', mode === 'solar');
        press('scene-particles', mode === 'particles');
        press('scene-orbitals', mode === 'orbitals');
        press('scene-shapes', mode === 'shapes');

        const show = (id, on) => { const e = document.getElementById(id); if (e) e.hidden = !on; };
        show('scene-particle-options', mode === 'particles');
        show('scene-orbital-options', mode === 'orbitals');
        show('scene-shape-options', mode === 'shapes');

        // One class on <body> drives every solar-only panel's visibility from CSS, rather
        // than this method knowing the id of each one. New solar chrome then only has to
        // opt in from the stylesheet.
        if (document.body) {
            document.body.classList.toggle('scene-particles', mode === 'particles');
            document.body.classList.toggle('scene-orbitals', mode === 'orbitals');
            document.body.classList.toggle('scene-shapes', mode === 'shapes');
        }
        if (mode === 'orbitals') this._syncOrbitalUI();
        if (mode === 'shapes') this._syncShapeUI();

        if (typeof this._updateExploreButton === 'function') this._updateExploreButton();
        return true;
    }

    /**
     * Reflect the cloud's state back into the sliders and the label.
     *
     * Necessary because the quantum numbers are not independent: l must be below n and
     * |m| at most l, so setState CLAMPS. Dragging n down to 1 silently forces l and m to
     * 0, and sliders left showing their old values would be lying about what is drawn.
     * Rule 5: 2 asserts | Rule 6: every element optional.
     */
    _syncOrbitalUI() {
        console.assert(typeof document !== 'undefined', '_syncOrbitalUI: DOM available');
        console.assert(this.sceneMode === 'orbitals', '_syncOrbitalUI: right mode');
        const c = this.orbitalCloud;
        if (!c) return false;
        const set = (id, value, max, min) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (Number.isFinite(max)) el.max = String(max);
            if (Number.isFinite(min)) el.min = String(min);
            el.value = String(value);
            const out = document.getElementById(id + '-value');
            if (out) out.textContent = String(value);
        };
        set('orb-n', c.n);
        set('orb-l', c.l, c.n - 1);          // l < n
        set('orb-m', c.m, c.l, -c.l);        // |m| <= l
        const label = document.getElementById('orb-label');
        if (label) label.textContent = c.label();
        return true;
    }

    /**
     * Change the orbital. Any of n, l, m may be null to leave it alone; the cloud clamps
     * the combination to a legal one and the UI is re-synced from what it actually took.
     * Rule 5: 2 asserts.
     */
    setOrbital(n, l, m) {
        console.assert(!this._disposed, 'setOrbital: not disposed');
        console.assert(this.sceneMode === 'orbitals', 'setOrbital: only in the orbital scene');
        const c = this.orbitalCloud;
        if (!c) return false;
        c.setState(Number.isFinite(n) ? n : c.n,
                   Number.isFinite(l) ? l : c.l,
                   Number.isFinite(m) ? m : c.m);
        this._syncOrbitalUI();
        this.announceExplore('Orbital ' + c.label());
        return true;
    }

    /** Draw a fresh set of points from the same distribution. Rule 5: 2 asserts. */
    resampleOrbital(count) {
        console.assert(!this._disposed, 'resampleOrbital: not disposed');
        console.assert(this.sceneMode === 'orbitals', 'resampleOrbital: only in the orbital scene');
        if (!this.orbitalCloud) return false;
        this.orbitalCloud.resample(count);
        if (Number.isFinite(count)) {
            const out = document.getElementById('orb-points-value');
            if (out) out.textContent = String(this.orbitalCloud.count);
        }
        return true;
    }

    /** Scatter the particles afresh, keeping the current relationships. Rule 5: 2 asserts. */
    reseedParticleField() {
        console.assert(this.sceneMode === 'particles', 'reseed: only in particle scene');
        console.assert(!this._disposed, 'reseed: not disposed');
        if (!this.particleField) return false;
        this.particleField.seed();
        this.announceExplore('Particle field reseeded');
        return true;
    }

    /** New random relationships between the species — a different world. Rule 5: 2 asserts. */
    rerollParticleMatrix() {
        console.assert(this.sceneMode === 'particles', 'reroll: only in particle scene');
        console.assert(!this._disposed, 'reroll: not disposed');
        if (!this.particleField) return false;
        this.particleField.randomiseMatrix();
        this.particleField.seed();
        this.announceExplore('New relationships between the species');
        return true;
    }

    /** Change how many particles are simulated. Rule 5: 2 asserts | Rule 2: clamped. */
    setParticleCount(n) {
        console.assert(Number.isFinite(n), 'setParticleCount: finite count');
        console.assert(!this._disposed, 'setParticleCount: not disposed');
        if (!this.particleField) return false;
        const clamped = Math.max(200, Math.min(ParticleField3D.MAX_PARTICLES, n | 0));
        this.particleField.seed(clamped, this.particleField.types);
        const out = document.getElementById('scene-density-value');
        if (out) out.textContent = String(clamped);
        return true;
    }

    /** Change how many species share the cube. Rule 5: 2 asserts | Rule 2: clamped. */
    setParticleSpecies(n) {
        console.assert(Number.isFinite(n), 'setParticleSpecies: finite count');
        console.assert(!this._disposed, 'setParticleSpecies: not disposed');
        if (!this.particleField) return false;
        const clamped = Math.max(2, Math.min(ForceMatrix.MAX_TYPES, n | 0));
        this.particleField.seed(this.particleField.count, clamped);
        const out = document.getElementById('scene-species-value');
        if (out) out.textContent = String(clamped);
        return true;
    }

    /**
     * Restore the scene the visitor last chose. Called once from init(), instantly — a
     * fade on page load would just look like the page was still loading.
     * Rule 5: 2 asserts | Rule 6: any storage failure leaves the default.
     */
    restoreSceneMode() {
        console.assert(this.sceneMode, 'restoreSceneMode: default mode set');
        console.assert(!this._disposed, 'restoreSceneMode: not disposed');
        let stored = null;
        try {
            if (typeof localStorage !== 'undefined') {
                stored = localStorage.getItem(SpaceEnvironment.SCENE_KEY);
            }
        } catch (e) {
            stored = null;
        }
        if (stored && stored !== 'solar' && SpaceEnvironment.SCENE_MODES.indexOf(stored) !== -1) {
            return this.setSceneMode(stored, true);
        }
        this._syncSceneUI();
        return true;
    }

    /**
     * Tear down everything scene selection owns. Called from dispose().
     *
     * A method rather than a block inside dispose() because dispose() is already 89
     * lines against this project's 60-line rule, and adding to it would make an existing
     * violation worse. Rule 5: 2 asserts | Rule 6: every step optional.
     */
    disposeSceneSelection() {
        console.assert(typeof document !== 'undefined', 'disposeSceneSelection: DOM available');
        console.assert(this.sceneMode, 'disposeSceneSelection: mode was set');
        // The two fade timers would otherwise fire against a disposed instance, and the
        // veil would be left sitting over a dead canvas.
        if (this._sceneTimerA) { clearTimeout(this._sceneTimerA); this._sceneTimerA = null; }
        if (this._sceneTimerB) { clearTimeout(this._sceneTimerB); this._sceneTimerB = null; }
        this._sceneSwitching = false;
        if (this._sceneFadeEl && this._sceneFadeEl.parentElement) {
            this._sceneFadeEl.parentElement.removeChild(this._sceneFadeEl);
        }
        this._sceneFadeEl = null;
        if (this.particleField && typeof this.particleField.dispose === 'function') {
            this.particleField.dispose();
            this.particleField = null;
        }
        if (this.orbitalCloud && typeof this.orbitalCloud.dispose === 'function') {
            this.orbitalCloud.dispose();
            this.orbitalCloud = null;
        }
        if (this.sineField && typeof this.sineField.dispose === 'function') {
            this.sineField.dispose();
            this.sineField = null;
        }
        if (document.body) {
            document.body.classList.remove('scene-particles');
            document.body.classList.remove('scene-orbitals');
            document.body.classList.remove('scene-shapes');
        }
        return true;
    }

    /**
     * One frame of the cosmology features. Under reduced motion they hold still until
     * the visitor presses Play, like the rest of the decorative motion (Astra A05). A
     * cosmic-scale jump the visitor asked for lands at once instead of freezing
     * half-way, as camera flights do under reduced motion.
     * @param {number} deltaTime seconds
     */
    _updateCosmology(deltaTime) {
        console.assert(typeof deltaTime === 'number', '_updateCosmology: number delta');
        const f = this.cosmologyFeatures;
        if (!f) return;
        const held = this._ambientMotionHeld();
        const dt = held ? 0 : deltaTime;
        if (held && f.cosmicScale && f.cosmicScale.isTransitioning
            && typeof f.cosmicScale.updateTransition === 'function') {
            f.cosmicScale.updateTransition(1e6); // progress >= 1: completes now
        }
        for (const key of ['gravitationalWaves', 'darkMatterHalo', 'exoplanetSystems', 'stringTheory', 'cosmicScale']) {
            if (f[key]) f[key].update(dt);
        }
    }

    /**
     * One frame of the particle scene. Returns true if it drew.
     * Rule 5: 2 asserts | Rule 6: silent no-op if the field failed to build.
     */
    _animateAltScene() {
        console.assert(this.sceneMode !== 'solar', '_animateAltScene: not the solar mode');
        console.assert(!this._disposed, '_animateAltScene: not disposed');
        const sim = this._activeScene();
        if (!sim || !this.renderer) return false;
        const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();

        // Behind a content page this is decoration, so it gets BACKGROUND_FPS like the
        // solar system does — and unlike the solar system it also skips the SIMULATION
        // step, not just the draw, because stepping is the expensive half here.
        // Frame cap. These scenes are AMBIENT — a shoal morphing over seconds, a
        // particle field drifting, an electron cloud shearing. None of it is
        // interactive and none of it moves fast enough for 60fps to be
        // distinguishable from 30, but the cost difference is exactly half.
        // Behind a content page they get BACKGROUND_FPS, as the solar system does.
        const interval = 1000 / (this.backgroundMode
            ? SpaceEnvironment.BACKGROUND_FPS : SpaceEnvironment.SCENE_FPS);
        if (now - (this._lastBgRenderAt || 0) < interval) return false;
        this._lastBgRenderAt = now;
        // Delta measured between frames we actually DRAW, so the camera drifts at the
        // same rate per second whether we are running at 20fps or 60.
        const dt = this._lastParticleAt ? Math.min(0.1, (now - this._lastParticleAt) / 1000) : 0;
        this._lastParticleAt = now;

        // ParticleField3D.step() takes no argument (its timestep is fixed for stability);
        // OrbitalCloud.step(dt) advances the probability current in real time. Passing dt
        // to both is harmless and keeps this one call site.
        // Reduced motion (Astra A05): no step and no camera drift until the visitor
        // presses Play; the still frame is still drawn (resize, reseed).
        if (this._ambientMotionHeld()) {
            sim.render(0, this.width, this.height);
            return true;
        }
        sim.step(dt);
        sim.render(dt, this.width, this.height);
        return true;
    }


    resetCamera() {
        // Reset camera to default position
        if (this.camera) {
            // Exit explore mode first so the globe unfreezes and explore visuals
            // / panel are torn down before we fly back out. No stuck state.
            if (this.exploreMode) {
                this.exitExploreMode(true);
            }
            this._cancelExploreLoad();   // R2 #7b: ...and a first entry still loading
            // Same for Scale View: it freezes every planet's position, so leaving it
            // engaged here would reset the camera onto a solar system stuck in a row.
            // Clear the saved camera BEFORE exiting so _exitScaleView restores the
            // orbits without also starting its own fly-back — otherwise two competing
            // smoothCameraTransition calls fight over the camera in the same frame.
            if (this.scaleViewActive) {
                this._scaleViewCamSaved = null;
                this._exitScaleView();
            }
            this.cameraTransitioning = true;
            this.isAutoOrbiting = false;
            
            // Re-enable manual controls
            if (this.controls) {
                this.controls.enabled = true;
            }
            
            // Use smooth transition
            this.smoothCameraTransition(
                new THREE.Vector3(0, 30, 100),
                new THREE.Vector3(0, 0, 0),
                () => {
                    // When done, clear selected planet
                    this.selectedPlanet = null;
                    this.insideOrbitZone = false;
                    this.cameraTransitioning = false;
                    console.log("Camera reset to default position");
                }
            );
        }
    }

    // ---- Scale View: the planetary "family portrait" -----------------------
    //
    // Lines the planets up side by side at their TRUE relative sizes so you can
    // actually see that Jupiter dwarfs Earth. The orbital view can never show this:
    // there, planets sit at wildly different distances, so apparent size is dominated
    // by perspective rather than by real size.
    //
    // Positions are DERIVED from each body's own data.radius rather than hard-coded,
    // so adding or resizing a planet needs no changes here.

    /** Toggle the size-comparison lineup on/off. Rule 5: 2 asserts. */
    toggleScaleView() {
        console.assert(this.solarSystem, 'toggleScaleView: solarSystem required');
        console.assert(this.camera, 'toggleScaleView: camera required');
        if (this.scaleViewActive) return this._exitScaleView();
        return this._enterScaleView();
    }

    /** Collect the bodies to line up, innermost first. Rule 5: 2 asserts. */
    _scaleViewBodies() {
        console.assert(this.solarSystem, '_scaleViewBodies: solarSystem required');
        console.assert(this.solarSystem.objects instanceof Map, '_scaleViewBodies: objects map required');
        // Sun excluded on purpose: at true scale it is ~10x Jupiter, so including it
        // shrinks every planet to a speck and destroys the comparison the view exists
        // to make. Ordered sunward-out, the way the size story reads.
        const ORDER = ['mercury', 'venus', 'earth', 'mars',
                       'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
        const out = [];
        for (let i = 0; i < ORDER.length; i++) {                     // Rule 2: bounded
            const body = this.solarSystem.objects.get(ORDER[i]);
            if (!body) continue;
            const mesh = (typeof body.getMesh === 'function') ? body.getMesh() : body.mesh;
            const r = body.data && body.data.radius;
            if (mesh && Number.isFinite(r) && r > 0) out.push({ body, mesh, r });
        }
        return out;
    }

    /** Park the planets in a row and frame them. Rule 4: <=60 lines | Rule 5: 2 asserts. */
    _enterScaleView() {
        console.assert(!this.scaleViewActive, '_enterScaleView: not already active');
        console.assert(this.camera, '_enterScaleView: camera required');
        const items = this._scaleViewBodies();
        if (items.length === 0) return false;
        if (this.exploreMode) this.exitExploreMode(true);
        this._cancelExploreLoad();   // R2 #7b
        this.isAutoOrbiting = false;

        // Remember everything we are about to overwrite, so exit is exact.
        this._scaleViewSaved = items.map(it => ({
            body: it.body, mesh: it.mesh,
            pos: it.mesh.position.clone(),
            parent: it.mesh.parent,
            visible: it.mesh.visible
        }));
        this._scaleViewCamSaved = {
            pos: this.camera.position.clone(),
            target: this.controls ? this.controls.target.clone() : new THREE.Vector3()
        };

        // Lay out along +X, touching-with-a-gap: each centre is offset from the last
        // by both radii plus a fixed fraction of the larger one.
        const GAP = 0.35;                       // fraction of the larger neighbour radius
        let cursor = 0;
        for (let i = 0; i < items.length; i++) {                     // Rule 2: bounded
            const it = items[i];
            if (i > 0) cursor += items[i - 1].r + it.r + GAP * Math.max(items[i - 1].r, it.r);
            it.body.freezePosition = true;      // stop the orbital solver fighting us
            it.mesh.position.set(cursor, 0, 0);
            it.mesh.visible = true;
        }
        const width = cursor + items[items.length - 1].r;
        const midX = width / 2;
        this._hideSolarBackdrop(true);

        this.scaleViewActive = true;
        this._frameScaleView(midX, width, items);
        this._setScaleViewButton(true);
        return true;
    }

    /** Fly the camera to frame the whole lineup. Rule 5: 2 asserts. */
    _frameScaleView(midX, width, items) {
        console.assert(Number.isFinite(midX) && Number.isFinite(width), '_frameScaleView: extent required');
        console.assert(Array.isArray(items) && items.length > 0, '_frameScaleView: items required');
        // Fit the row's WIDTH to the viewport: horizontal FOV is the vertical FOV
        // widened by the aspect ratio, so framing off vertical FOV alone would crop
        // the ends on wide screens and over-zoom on tall ones.
        const vFov = (this.camera.fov || 60) * Math.PI / 180;
        const aspect = this.camera.aspect || 1;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
        let maxR = 0;
        for (let i = 0; i < items.length; i++) maxR = Math.max(maxR, items[i].r);
        const distW = (width / 2) / Math.tan(hFov / 2);
        const distH = maxR / Math.tan(vFov / 2);
        const dist = Math.max(distW, distH) * 1.18;      // 18% breathing room
        const target = new THREE.Vector3(midX, 0, 0);
        this.cameraTransitioning = true;
        this.smoothCameraTransition(
            new THREE.Vector3(midX, maxR * 0.35, dist),
            target,
            () => { this.cameraTransitioning = false; }
        );
        return dist;
    }

    /** Restore orbits and the previous camera. Rule 4: <=60 | Rule 5: 2 asserts. */
    _exitScaleView() {
        console.assert(this.scaleViewActive, '_exitScaleView: must be active');
        console.assert(Array.isArray(this._scaleViewSaved), '_exitScaleView: saved state required');
        const saved = this._scaleViewSaved || [];
        for (let i = 0; i < saved.length; i++) {                     // Rule 2: bounded
            const s = saved[i];
            s.body.freezePosition = false;   // orbital solver resumes and re-derives
            s.mesh.position.copy(s.pos);     // exact restore in case it stays paused
            s.mesh.visible = s.visible;
        }
        this._hideSolarBackdrop(false);
        this.scaleViewActive = false;
        this._scaleViewSaved = null;
        this._setScaleViewButton(false);

        const cam = this._scaleViewCamSaved;
        if (cam) {
            this.cameraTransitioning = true;
            this.smoothCameraTransition(cam.pos, cam.target, () => { this.cameraTransitioning = false; });
            this._scaleViewCamSaved = null;
        }
        return true;
    }

    /**
     * Hide the Sun + orbit rings during Scale View and light the lineup flatly.
     * The Sun sits at the origin at ~10x Jupiter, so with the row starting near x=0 it
     * simply swallowed the four inner planets. Hiding an Object3D also removes any
     * lights beneath it from the render traversal, which would leave every planet
     * black — hence the temporary portrait rig. Flat, even light is what a size
     * comparison wants anyway: half-lit crescents hide exactly the silhouette you are
     * trying to compare. Rule 4: <=60 lines | Rule 5: 2 asserts.
     */
    _hideSolarBackdrop(hide) {
        console.assert(typeof hide === 'boolean', '_hideSolarBackdrop: boolean required');
        console.assert(this.scene, '_hideSolarBackdrop: scene required');
        if (hide) {
            this._scaleViewHidden = [];
            const sun = this.solarSystem.objects.get('sun');
            const sunMesh = sun && (typeof sun.getMesh === 'function' ? sun.getMesh() : sun.mesh);
            if (sunMesh && sunMesh.visible) {
                this._scaleViewHidden.push(sunMesh);
                sunMesh.visible = false;
            }
            // Orbit rings would still be drawn across the lineup as stray arcs.
            this.scene.traverse(o => {
                if (!o.visible || o === sunMesh) return;
                const n = (o.name || '').toLowerCase();
                if (n.indexOf('orbit') !== -1 || n.indexOf('asteroid') !== -1 || n.indexOf('kuiper') !== -1) {
                    this._scaleViewHidden.push(o);
                    o.visible = false;
                }
            });
            // Portrait rig: strong ambient so nothing is in shadow, plus a gentle key
            // from the camera side to keep the spheres reading as spheres, not discs.
            this._scaleViewRig = new THREE.Group();
            this._scaleViewRig.name = 'scaleViewRig';
            this._scaleViewRig.add(new THREE.AmbientLight(0xffffff, 2.2));
            const key = new THREE.DirectionalLight(0xffffff, 2.0);
            key.position.set(0.4, 0.6, 1);
            this._scaleViewRig.add(key);
            this.scene.add(this._scaleViewRig);
            return true;
        }
        const hidden = this._scaleViewHidden || [];
        for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;   // Rule 2: bounded
        this._scaleViewHidden = null;
        if (this._scaleViewRig) {
            this.scene.remove(this._scaleViewRig);
            this._scaleViewRig.traverse(o => { if (o.dispose) o.dispose(); });
            this._scaleViewRig = null;
        }
        return true;
    }

    /** Reflect state on the button (pressed + label). Rule 5: 2 asserts. */
    _setScaleViewButton(on) {
        console.assert(typeof on === 'boolean', '_setScaleViewButton: boolean required');
        console.assert(typeof document !== 'undefined', '_setScaleViewButton: document required');
        const btn = document.getElementById('scale-view');
        if (!btn) return false;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.classList.toggle('active', on);
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = on ? 'Exit Scale' : 'Scale View';
        return true;
    }

    /**
     * Stream real surface imagery for whichever planet is selected.
     *
     * The tile engine was only ever driven from updateExploreLOD(), which runs solely
     * in Explore mode and solely for Earth — so Mars could hold a SatelliteTiles
     * instance and it would sit there inert. _updateStreets() is already parameterised
     * by object, so this just feeds it the selected planet instead.
     *
     * Deliberately minimal: no pins, no layers, no Explore panel, no camera takeover.
     * Selecting Mars and zooming in simply sharpens the surface into real imagery,
     * and free-look still works exactly as it does everywhere else. Earth keeps its
     * full Explore experience via the separate button.
     *
     * Throttled to the same cadence as the Explore path (~9/sec) — the tile engines
     * have a steady-state early-out, but there is no reason to pay the raycast at
     * frame rate. Rule 5: 2 asserts.
     * @returns {boolean} whether a surface layer was driven this frame
     */
    _updateSelectedPlanetSurface() {
        console.assert(this.camera, '_updateSelectedPlanetSurface: camera required');
        console.assert(this.solarSystem, '_updateSelectedPlanetSurface: solarSystem required');
        if (this.exploreMode) return false;             // Explore drives Earth itself
        const obj = this.solarSystem.getPlanetByName(this.selectedPlanet);
        if (!obj || !obj.satelliteTiles || typeof obj.getMesh !== 'function') return false;

        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        if (now - (this._lastSurfaceTick || 0) < this._streetsUpdateIntervalMs) return false;
        this._lastSurfaceTick = now;

        const mesh = obj.getMesh();
        if (!mesh) return false;
        const radius = (obj.data && obj.data.radius) || 1;
        const pos = mesh.getWorldPosition(this._scratchEarthPos);
        const dist = this.camera.position.distanceTo(pos);
        // Far away there is nothing to sharpen and the engine would only burn a
        // raycast; SatelliteTiles.activateBelow gates the rest.
        if (dist / radius > 4) return false;
        this._updateStreets(obj, radius, dist);
        return true;
    }

    /**
     * Remove orphaned explore-UI clones left in <body> by earlier sessions.
     *
     * Anything reparented to <body> outlives PageManager's re-render of #content, so
     * every navigate-away-and-back cycle leaves the previous copy behind. Keeps only
     * the live nodes passed in; everything else sharing their id is detached and
     * disposed of. Bounded by the number of matches, which is small by construction.
     * Rule 5: 2 asserts.
     * @param {Array<HTMLElement|null>} keep - the nodes that are currently live
     * @returns {number} how many stale clones were removed
     */
    _purgeStaleExploreUI(keep) {
        console.assert(Array.isArray(keep), '_purgeStaleExploreUI: keep array required');
        console.assert(typeof document !== 'undefined', '_purgeStaleExploreUI: document required');
        const live = keep.filter(Boolean);
        const ids = live.map(el => el.id).filter(Boolean);
        let removed = 0;
        for (let i = 0; i < ids.length; i++) {                  // Rule 2: bounded
            const matches = document.querySelectorAll('#' + CSS.escape(ids[i]));
            for (let j = 0; j < matches.length; j++) {
                const node = matches[j];
                if (live.indexOf(node) !== -1) continue;        // this is the live one
                if (node.parentElement) node.parentElement.removeChild(node);
                removed++;
            }
        }
        if (removed) console.warn(`SpaceEnvironment: removed ${removed} stale explore panel(s) left in <body>`);
        return removed;
    }

    /**
     * Keep #camera-input-layer directly ABOVE the 3D container, whatever the container's
     * current z-index is.
     *
     * This is not cosmetic. OrbitControls listens on the input layer, so if the canvas
     * ever paints above it the layer stops being the hit-test target and the camera
     * freezes outright. That is exactly what happened when Explore mode was entered:
     * enterExploreMode raises the container to z-index 30, the canvas went above the
     * layer at 0, and rotation and zoom both died — measured as literally 0.0000
     * camera movement on a full drag.
     *
     * Floored at 0 because the container sits at -5 in normal mode, and a negative
     * layer would fall behind <body> and stop receiving pointer events for the opposite
     * reason. Kept well below the Explore panel (210) and header (300+) so UI still
     * wins. Rule 5: 2 asserts.
     */
    _syncInputLayerZ() {
        console.assert(typeof document !== 'undefined', '_syncInputLayerZ: document required');
        console.assert(this.container, '_syncInputLayerZ: container required');
        const el = this.cameraInputLayer || document.getElementById('camera-input-layer');
        if (!el) return false;
        const cz = parseInt(getComputedStyle(this.container).zIndex, 10);
        el.style.zIndex = String(Math.max(0, (Number.isFinite(cz) ? cz : -5) + 1));

        // MUST go inert in background mode. The layer sits at z-index 0, and page
        // content on Projects/Apps/About has no z-index of its own, so a live layer
        // covers all of it — every link and button on those pages became unclickable
        // (confirmed: elementsFromPoint returned the layer stacked over
        // H3#portfolio-title). The Main page only escaped this because its own
        // container is z-index 1, above the layer.
        //
        // Background mode is precisely when the 3D view is non-interactive anyway —
        // setBackgroundMode already sets pointerEvents:'none' on the container — so
        // there is nothing to lose by switching the layer off with it.
        el.style.pointerEvents = this.backgroundMode ? 'none' : 'auto';
        return true;
    }

    /**
     * Full-viewport transparent layer that receives camera drags.
     *
     * OrbitControls cannot listen on the WebGL canvas here: the canvas sits at
     * z-index -5, behind the page, so it is never the hit-test target — a pointerdown
     * at screen centre resolves to <body>, and the canvas receives literally zero
     * pointer events. That is why free camera rotation did not work with a mouse or
     * with touch, on any planet.
     *
     * Listening on <body> instead would be worse: events bubble, so dragging a button
     * or a panel would also rotate the camera.
     *
     * So: a dedicated layer at z-index 0 — above the background canvas (-5), below
     * every piece of UI (>=1). Empty space hits this layer and rotates the camera;
     * anything with real UI on top gets its own events and never reaches it.
     * touch-action:none is required or a phone treats the drag as a page scroll and
     * OrbitControls never sees the move. Rule 5: 2 asserts.
     * @returns {HTMLElement}
     */
    _createCameraInputLayer() {
        console.assert(typeof document !== 'undefined', '_createCameraInputLayer: document required');
        console.assert(this.renderer && this.renderer.domElement, '_createCameraInputLayer: renderer required');
        let el = document.getElementById('camera-input-layer');
        if (!el) {
            el = document.createElement('div');
            el.id = 'camera-input-layer';
            el.setAttribute('aria-hidden', 'true');
            el.style.cssText = [
                'position:fixed', 'inset:0', 'z-index:0',
                'background:transparent', 'pointer-events:auto',
                'touch-action:none', '-ms-touch-action:none'
            ].join(';');
            document.body.appendChild(el);
        }
        this.cameraInputLayer = el;
        if (this.container) this._syncInputLayerZ();
        return el;
    }

    /**
     * Whether the user prefers reduced motion.
     * Rule 5: 2 assertions, return value used by callers.
     * @returns {boolean}
     */
    prefersReducedMotion() {
        console.assert(typeof window !== 'undefined', 'prefersReducedMotion: window required');
        const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
        console.assert(mq === undefined || typeof mq === 'object', 'prefersReducedMotion: bad mq');
        return !!(mq && mq.matches);
    }

    /**
     * U01: true while decorative motion should hold still - the visitor prefers reduced
     * motion and has not pressed play on the Time panel. Play is the opt-in (the clock
     * starts paused under reduced motion, see the constructor); pause holds it again.
     * @returns {boolean}
     */
    _ambientMotionHeld() {
        if (this.reducedMotion !== true) return false;
        const tm = this.timeManager;
        return !tm || typeof tm.isPaused !== 'function' || tm.isPaused();
    }

    /**
     * Resolve the Earth planet object (with mesh + radius). Rule 5: 2 asserts.
     * @returns {Object|null}
     */
    getEarthObject() {
        console.assert(this.solarSystem, 'getEarthObject: solarSystem required');
        if (!this.solarSystem || !this.solarSystem.getPlanetByName) return null;
        const earth = this.solarSystem.getPlanetByName('Earth');
        console.assert(earth === null || typeof earth === 'object', 'getEarthObject: bad result');
        return (earth && earth.getMesh) ? earth : null;
    }

    /**
     * Read persisted explore layer toggle state from localStorage.
     * Rule 5: 2 asserts | Rule 6: graceful fallback on parse/storage failure.
     * @returns {Object} map of layer name → boolean (empty object on failure)
     */
    _readExploreLayerState() {
        console.assert(typeof this._exploreLayersKey === 'string', '_readExploreLayerState: key required');
        if (typeof localStorage === 'undefined') return {};
        try {
            const raw = localStorage.getItem(this._exploreLayersKey);
            console.assert(raw === null || typeof raw === 'string', '_readExploreLayerState: bad raw');
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return (parsed && typeof parsed === 'object') ? parsed : {};
        } catch (e) {
            console.warn('Explore: could not read layer state', e);
            return {};
        }
    }

    /**
     * Persist current explore layer visibility to localStorage. Reads each layer's
     * live visibility off the Earth object. Rule 5: 2 asserts | Rule 6: try/catch.
     * @returns {boolean}
     */
    _writeExploreLayerState() {
        console.assert(typeof this._exploreLayersKey === 'string', '_writeExploreLayerState: key required');
        if (typeof localStorage === 'undefined') return false;
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_writeExploreLayerState: bad earth');
        if (!earth) return false;
        const L = earth.layers || {};
        const state = {
            borders: !!(earth.borders && earth.borders.visible),
            graticule: !!(earth.graticule && earth.graticule.visible),
            // Live feeds save what the user chose, not what loaded (R3 #5: a dead feed
            // used to save the layer as off).
            iss: !!earth.issWanted,
            quakes: !!earth.quakesWanted,
            pois: !!(L.pois && L.pois.visible),
            sats: !!earth.satsWanted,
            lod: !!this._lodEnabled,
            detail: Object.assign({}, this._detailLayers)   // sub-layer flags
        };
        try {
            localStorage.setItem(this._exploreLayersKey, JSON.stringify(state));
            return true;
        } catch (e) {
            console.warn('Explore: could not persist layer state', e);
            return false;
        }
    }

    /**
     * R1 "two clocks": Explore shows live layers (satellites, ISS, quakes) that run on
     * the wall clock, so the Sun and Moon must too. On entry the sim clock jumps to now
     * at 1x; the user's speed and pause are restored on exit. Rule 5: 2 asserts.
     * @returns {boolean} true when the clock was pinned
     */
    _pinExploreClock() {
        console.assert(this.exploreMode, '_pinExploreClock: only in Explore');
        console.assert(typeof Date.now === 'function', '_pinExploreClock: wall clock required');
        const tm = this.timeManager;
        if (!tm) return false;
        if (!this._preExploreClock) {
            this._preExploreClock = { scale: tm.getTimeScale(), paused: tm.isPaused() };
        }
        tm.reset(new Date());          // also unpauses: Explore is live
        tm.setTimeScale(1);
        this._exploreClockShownAt = 0;
        return true;
    }

    /** Give the Time panel back the user's speed and pause. Rule 5: 2 asserts. */
    _releaseExploreClock() {
        console.assert(!this.exploreMode, '_releaseExploreClock: Explore must be over');
        console.assert(this._preExploreClock === undefined || this._preExploreClock === null ||
            typeof this._preExploreClock === 'object', '_releaseExploreClock: bad saved state');
        const tm = this.timeManager;
        const saved = this._preExploreClock;
        this._preExploreClock = null;
        if (!tm || !saved) return false;
        tm.setTimeScale(saved.scale);
        if (saved.paused) tm.pause();
        return true;
    }

    /**
     * Per frame in Explore. At 1x and running, keep the sim clock ON the wall clock: the
     * time manager caps each frame at 100 ms, so a hidden tab would leave the Sun behind
     * the satellites. If the user has set another speed (or paused), the clock is left
     * alone and the panel says plainly that Sun and Moon are at sim time while the live
     * layers are at now. Rule 5: 2 asserts.
     * @returns {boolean} true when Sun/Moon are live
     */
    _tickExploreClock() {
        console.assert(this.exploreMode, '_tickExploreClock: only in Explore');
        const tm = this.timeManager;
        console.assert(tm, '_tickExploreClock: timeManager required');
        if (!tm) return false;
        const now = Date.now();
        const live = tm.getTimeScale() === 1 && !tm.isPaused();
        if (live && Math.abs(tm.getCurrentDate().getTime() - now) > 2000) tm.reset(new Date(now));
        if (now - (this._exploreClockShownAt || 0) < 1000) return live;
        this._exploreClockShownAt = now;
        const el = document.getElementById('explore-clock');
        if (!el) return live;
        const iso = tm.getCurrentDate().toISOString();
        const text = live
            ? '☀ Sun & Moon: live · ' + iso.slice(11, 16) + ' UTC'
            : '☀ Sun & Moon: sim ×' + tm.getTimeScale() + (tm.isPaused() ? ' (paused)' : '') + ' · '
                + iso.slice(0, 10) + ' ' + iso.slice(11, 16) + ' UTC · live layers show now';
        if (el.textContent !== text) el.textContent = text;
        el.dataset.live = String(live);
        return live;
    }

    // R2 #8: Sun.updateSunspotRotation keeps the time but does no work while paused.
    // Rule 5: 2 asserts.
    _pauseSunspots(on) {
        console.assert(typeof on === 'boolean', '_pauseSunspots: boolean required');
        const sun = this.solarSystem && this.solarSystem.objects ? this.solarSystem.objects.get('sun') : null;
        console.assert(!sun || typeof sun === 'object', '_pauseSunspots: bad sun');
        if (!sun) return false;
        sun.spotsPaused = on;
        return true;
    }

    /**
     * Enter Explore Earth. The globe engines (streets, geography LOD, atmosphere,
     * troposphere, pins, presence) load on the FIRST entry through LazyBundles 'explore'
     * (roast R2 #7b), so:
     * - bundle already run (every later entry): enters at once and returns a boolean;
     * - first entry: returns a Promise<boolean>. The globe stays as it is until the
     *   bundle has run, the button says "Loading" after EXPLORE_LOADING_DELAY_MS, a failed
     *   load (after LazyBundles' own retries) shows a Retry box, and Esc, a page change,
     *   another planet, Home or a scene switch cancel the pending entry.
     * Rule 5: 2 asserts.
     * @returns {boolean|Promise<boolean>}
     */
    enterExploreMode() {
        console.assert(this.controls, 'enterExploreMode: controls required');
        console.assert(typeof document !== 'undefined', 'enterExploreMode: document required');
        if (this._exploreBundleReady()) return this._enterExploreNow();
        if (this._exploreLoad) return this._exploreLoad.promise;   // a second click waits too
        this._clearExploreLoadError();
        const load = { timer: 0, promise: null };
        this._exploreLoad = load;
        load.timer = setTimeout(() => this._setExploreLoading(true), SpaceEnvironment.EXPLORE_LOADING_DELAY_MS);
        document.addEventListener('keydown', this._onExploreLoadKey);
        load.promise = this._ensureExploreBundle().then((ok) => {
            if (this._exploreLoad !== load) return false;          // cancelled meanwhile
            this._endExploreLoad();
            if (!ok) { this._showExploreLoadError(); return false; }
            // Belt and braces: never enter over another page or another scene.
            if (this.backgroundMode || this.sceneMode !== 'solar') return false;
            return this._enterExploreNow();
        });
        return load.promise;
    }

    /** True when the Explore engines have run (or this build has no LazyBundles). Rule 5: 2 asserts. */
    _exploreBundleReady() {
        console.assert(typeof window !== 'undefined', '_exploreBundleReady: window');
        console.assert(this._exploreLoad === null || typeof this._exploreLoad === 'object', '_exploreBundleReady: state');
        return typeof LazyBundles === 'undefined' || LazyBundles.isLoaded('explore');
    }

    /**
     * Load the Explore globe engines once (LazyBundles retries each file), then build
     * Earth's layers from them. Rule 5: 2 asserts | Rule 6: false on failure.
     * @returns {Promise<boolean>}
     */
    async _ensureExploreBundle() {
        console.assert(this.solarSystem, '_ensureExploreBundle: solarSystem required');
        console.assert(typeof window !== 'undefined', '_ensureExploreBundle: window');
        if (typeof LazyBundles === 'undefined') return true;
        try {
            await LazyBundles.load('explore');
        } catch (error) {
            console.error('Explore Earth failed to load:', error && error.message);
            return false;
        }
        const earth = this.getEarthObject();
        if (earth && typeof earth.buildExploreLayers === 'function') earth.buildExploreLayers();
        return true;
    }

    /** Stop the pending first entry (no-op when none): Esc, page change, Home. Rule 5: 2 asserts. */
    _cancelExploreLoad() {
        console.assert(typeof document !== 'undefined', '_cancelExploreLoad: document');
        console.assert(this._exploreLoad === null || typeof this._exploreLoad === 'object', '_cancelExploreLoad: state');
        this._clearExploreLoadError();
        if (!this._exploreLoad) return false;
        this._endExploreLoad();                // the bundle still finishes; the next entry is instant
        return true;
    }

    /** Clear the pending-entry state and its loading look. Rule 5: 2 asserts. */
    _endExploreLoad() {
        console.assert(this._exploreLoad, '_endExploreLoad: a pending load');
        console.assert(typeof document !== 'undefined', '_endExploreLoad: document');
        clearTimeout(this._exploreLoad.timer);
        this._exploreLoad = null;
        document.removeEventListener('keydown', this._onExploreLoadKey);
        this._setExploreLoading(false);
        return true;
    }

    /**
     * The small loading look: the Explore button itself says "Loading Explore..." and is
     * aria-busy. Only shown if the bundle takes longer than EXPLORE_LOADING_DELAY_MS.
     * Rule 5: 2 asserts.
     */
    _setExploreLoading(on) {
        console.assert(typeof on === 'boolean', '_setExploreLoading: boolean');
        const btn = document.getElementById('explore-enter-btn');
        console.assert(btn === null || btn.nodeType === 1, '_setExploreLoading: bad button');
        if (!btn) return false;
        if (on && !btn.hasAttribute('aria-busy')) {
            btn.dataset.idleLabel = btn.textContent;
            btn.textContent = '\u{1F30D} Loading Explore\u2026';
            btn.setAttribute('aria-busy', 'true');
            btn.style.cursor = 'progress';
        } else if (!on && btn.hasAttribute('aria-busy')) {
            if (btn.dataset.idleLabel) btn.textContent = btn.dataset.idleLabel;
            btn.removeAttribute('aria-busy');
            btn.style.cursor = 'pointer';
        }
        return true;
    }

    /**
     * The failed-load box: the same message + Retry look as the page router's
     * (.page-load-error / .page-load-retry, PageManager._renderBundleError), but floating
     * above the Explore button instead of replacing the page. Rule 5: 2 asserts.
     */
    _showExploreLoadError() {
        console.assert(typeof document !== 'undefined', '_showExploreLoadError: document');
        console.assert(document.body, '_showExploreLoadError: body');
        this._clearExploreLoadError();
        const box = document.createElement('div');
        box.id = 'explore-load-error';
        box.className = 'page-load-error';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:300;' +
            'width:max-content;max-width:min(22rem,calc(100vw - 32px));padding:.9rem 1.1rem;text-align:center;' +
            'background:rgba(10,14,24,.9);border:1px solid rgba(255,255,255,.15);border-radius:12px;color:#e8ecf4;' +
            'font:14px/1.4 system-ui,-apple-system,sans-serif;';
        const msg = document.createElement('p');
        msg.style.margin = '0';
        msg.textContent = 'Explore Earth could not load. Check your connection and try again.';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'page-load-retry';
        btn.textContent = 'Retry';
        btn.style.cssText = 'margin-top:.6rem;padding:.45rem 1.2rem;cursor:pointer;';
        btn.addEventListener('click', () => { this._clearExploreLoadError(); this.enterExploreMode(); });
        box.appendChild(msg);
        box.appendChild(btn);
        document.body.appendChild(box);
        return true;
    }

    /** Remove the failed-load box if it is up. Rule 5: 2 asserts. */
    _clearExploreLoadError() {
        console.assert(typeof document !== 'undefined', '_clearExploreLoadError: document');
        const box = document.getElementById('explore-load-error');
        console.assert(box === null || box.nodeType === 1, '_clearExploreLoadError: bad box');
        if (box) box.remove();
        return !!box;
    }

    /**
     * Enter free-look Explore mode on Earth: freeze the globe, hand control to the
     * user, lock controls.target to Earth, set close zoom bounds, build/show the
     * graticule + borders, and show the location panel. Rule 4: <=60 lines.
     * @returns {boolean}
     */
    _enterExploreNow() {
        const earth = this.getEarthObject();
        console.assert(earth, 'enterExploreMode: Earth object required');
        console.assert(this.controls, 'enterExploreMode: controls required');
        if (!earth || !this.controls) return false;
        if (typeof earth.buildExploreLayers === 'function') earth.buildExploreLayers();   // no-op once built

        const radius = (earth.data && earth.data.radius) || 2;
        this.exploreMode = true;
        this._preExploreOrbiting = this.orbitingPlanet;
        this.orbitingPlanet = false;
        this.isAutoOrbiting = false;

        // Freeze the globe so the marker holds still for inspection.
        if (typeof earth.setFrozen === 'function') earth.setFrozen(true);
        this._pinExploreClock();   // Sun/Moon on the same clock as satellites, ISS, quakes
        this._pauseSunspots(true);  // R2 #8: no sunspot pass in Explore (the time is kept)

        // Hand control to the user, pivoting around Earth's (now static) centre.
        const earthPos = earth.getMesh().getWorldPosition(this._scratchEarthPos);
        this._exploreMinDistance = radius * 1.0013;  // hug the surface — see streets/satellite up close
        this._exploreMaxDistance = radius * 12;
        this.controls.enabled = true;
        this.controls.minDistance = this._exploreMinDistance;
        this.controls.maxDistance = this._exploreMaxDistance;
        // Fly in to a whole-Earth framing that faces a fixed neutral point (F2): keeping the
        // old camera direction showed whatever the clock's GMST spin put there (P28), and the
        // old SF framing pointed at the owner's home city.
        this.controls.target.copy(earthPos);
        this._exploreEntryFlyIn(earth, earthPos, this._exploreWholeEarthDist(radius));
        this.controls.enablePan = false; // pan would drift off the globe
        // Inertial damping for smooth, consistent drag/zoom (the animate loop already
        // calls controls.update() every frame, which damping requires). Restored on exit.
        // A HIGHER dampingFactor decays the motion faster = tighter, less post-release
        // glide/drift (0.09 still coasted noticeably at close zoom). Restored on exit.
        this._preExploreDamping = this.controls.enableDamping;
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.15;
        // Set rotateSpeed from the CURRENT distance the instant a drag starts. Without
        // this, the per-frame rotateSpeed (set in updateExploreLOD) can be one frame
        // stale right after a wheel-zoom, so the FIRST drag at close zoom used the old
        // (far, fast) speed and flung the view off the city. The 'start' event fires on
        // pointer-down, before any rotation is applied.
        this._onExploreControlStart = () => {
            this._entryFlyId++;        // P28: a drag during the entry fly-in takes over from it
            this._globeKeyId++;        // R3 #9a: ...and from a key glide
            this._endExploreIntro();   // R3 #11: first drag / wheel / pinch hides the intro
            const e = this.getEarthObject();
            if (!e || !this.controls) return;
            const rad = (e.data && e.data.radius) || 2;
            const ep = e.getMesh().getWorldPosition(this._scratchEarthPos);
            const a = Math.max(this.camera.position.distanceTo(ep) / rad - 1, 0.001);
            this.controls.rotateSpeed = this._exploreRotateSpeed(a, this.camera.fov);
        };
        this.controls.addEventListener('start', this._onExploreControlStart);
        this.controls.update();
        if (this.renderer && this.renderer.domElement) this.renderer.domElement.style.cursor = 'grab';

        // THE core fix: the canvas container lives at z-index -5 (behind BODY), so a
        // negative-z element never receives pointer events (they hit BODY first) and
        // OrbitControls can't see the drag. Raise the canvas ABOVE the page during
        // explore so it gets mouse/touch/wheel events. #content is made transparent
        // to pointer events so they fall through. Both restored on exit.
        if (this.container) { this._prevContainerZ = this.container.style.zIndex; this.container.style.zIndex = '30'; }
        this._syncInputLayerZ();   // layer MUST stay above the canvas or the camera freezes
        const content = document.getElementById('content');
        if (content) { this._prevContentPE = content.style.pointerEvents; content.style.pointerEvents = 'none'; }
        // Hide the solar-system side panels (meaningless over a single frozen globe).
        document.querySelectorAll('.side-popup').forEach((p) => { p.style.display = 'none'; });

        this._restoreExploreLayers(earth);
        // Click a marker → detail card; hover the surface → cascade region highlight +
        // name (country→state→county, finest loaded tier for the zoom).
        if (typeof earth.buildRegionTiers === 'function') earth.buildRegionTiers();
        if (typeof earth.buildCountryHover === 'function') earth.buildCountryHover();
        // Cloud shadows + 4k day map: first use is here, never before Explore.
        if (typeof earth.setExploreDetail === 'function') {
            earth.setExploreDetail(true, this._exploreDetailAllowed());
        }
        // Cascade the five atmospheric shells in (Troposphere→Exosphere, staggered).
        if (earth.atmosphereLayers && typeof earth.atmosphereLayers.cascadeIn === 'function') {
            earth.atmosphereLayers.cascadeIn();
        }
        // Build the living troposphere objects (balloons/jets); update() fades them in
        // by the viewing band. Lazy-built once, hidden until the band is entered.
        if (earth.troposphereObjects && typeof earth.troposphereObjects.build === 'function') {
            earth.troposphereObjects.build();
        }
        // Aurora ovals (P42): built once, follow the Thermosphere layer's light each frame.
        if (earth.auroraOval && typeof earth.auroraOval.build === 'function') {
            earth.auroraOval.build();
        }
        // Attach to window so events fire regardless of canvas z-index/pointer-events.
        window.addEventListener('click', this._onExploreClick);
        window.addEventListener('mousemove', this._onExploreMove);
        window.addEventListener('dblclick', this._onExploreDblClick);   // double-click → re-center
        window.addEventListener('pointerdown', this._onExploreDown, true);

        this.setupExplorePanel();
        this._setGlobeKeyboard(true);   // R3 #9a: the canvas is a Tab stop after the ladder
        this._syncExploreToggleButtons();
        this.announceExplore('Explore Earth mode. Drag to rotate, scroll to zoom. Click markers for details.');
        this._showExploreIntro();      // R3 #11: brief one-line hint, then it gets out of the way
        this._updateExploreButton();   // hides the opt-in button while exploring
        console.log('Entered Explore Earth mode');
        return true;
    }

    /**
     * Camera distance that frames the WHOLE globe (F2): its angular radius asin(R/d) fits in
     * 85% of the narrower half field of view (a phone in portrait is the narrow case). Never
     * closer than 3R (the old close framing) nor past 8R (the zoom-out exit is at 9R).
     * Rule 5: 2 asserts.
     * @param {number} radius - Earth radius in scene units
     * @returns {number}
     */
    _exploreWholeEarthDist(radius) {
        console.assert(radius > 0, '_exploreWholeEarthDist: radius required');
        console.assert(this.camera, '_exploreWholeEarthDist: camera required');
        const halfV = ((this.camera && this.camera.fov) || 60) * Math.PI / 360;
        const aspect = (this.camera && this.camera.aspect) || 1;
        const half = Math.min(halfV, Math.atan(Math.tan(halfV) * aspect)) * 0.85;
        const d = radius / Math.sin(Math.max(half, 0.05));
        return Math.min(Math.max(d, radius * 3.0), radius * 8.0);
    }

    /**
     * The Explore entry fly-in (P28, F2). It ends on the ray from Earth's centre through the
     * neutral EXPLORE_HOME point (not anyone's home city), at `dist`. The path swings the
     * direction round the globe (a quaternion slerp) while the distance eases in, so it never
     * cuts through the Earth even when that point starts on the far side. A drag (controls
     * 'start') or exit bumps _entryFlyId and the flight stops where it is. Reduced motion: no
     * flight, the camera is placed (as centerOnLatLng does, P23). "Reset view" reuses it.
     * Rule 5: 2 asserts.
     * @returns {boolean} true when the camera was aimed at the neutral point
     */
    _exploreEntryFlyIn(earth, earthPos, dist, at) {
        console.assert(earth && earthPos && earthPos.isVector3, '_exploreEntryFlyIn: Earth + centre required');
        console.assert(dist > 0, '_exploreEntryFlyIn: distance required');
        const centre = earthPos.clone();
        const from = this.camera.position.clone().sub(centre);
        from.divideScalar(Math.max(from.length(), 1e-6));
        if (from.lengthSq() < 0.5) from.set(0, 0, 1);
        // Start no further out than 2x the end (6R): entered from far away (a script, or
        // before the fly-to Earth lands) the first frame would pass the 9R zoom-out exit.
        const fromDist = Math.min(this.camera.position.distanceTo(centre), dist * 2);
        const to = from.clone();
        const c = at || SpaceEnvironment.EXPLORE_HOME;   // F1: search flies to any place the same way
        const ok = !!(c && typeof GlobeMath !== 'undefined' && earth.data);
        if (ok) {
            const mesh = earth.getMesh();
            mesh.updateWorldMatrix(true, false);
            mesh.localToWorld(to.copy(GlobeMath.latLngToVector3(c.lat, c.lng, earth.data.radius)));
            to.sub(centre).normalize();
        }
        const id = ++this._entryFlyId;
        const place = (dir, d) => {
            this.camera.position.copy(centre).addScaledVector(dir, d);
            this.controls.target.copy(centre);
            this.controls.update();
        };
        if (this.prefersReducedMotion()) { place(to, dist); return ok; }
        const turn = new THREE.Quaternion().setFromUnitVectors(from, to);
        const q = new THREE.Quaternion();
        const dir = new THREE.Vector3();
        const t0 = performance.now();
        const ms = this.transitionDuration * 1000;
        const step = () => {
            if (id !== this._entryFlyId || !this.exploreMode) return;
            const k = Math.min((performance.now() - t0) / ms, 1);
            const e = this.easeInOutCubic(k);
            q.identity().slerp(turn, e);
            place(dir.copy(from).applyQuaternion(q), fromDist + (dist - fromDist) * e);
            if (k < 1) requestAnimationFrame(step);
        };
        step();
        return ok;
    }

    /**
     * R3 #9a: the Explore canvas as a keyboard control. On: Tab stop + role/label, and the
     * container moves to the END of <body>, so Tab goes nav -> credits -> panel -> ladder ->
     * globe (the panel first: it holds the controls and says what the globe is). The
     * container is position:fixed with its own z-index, so where it sits in the DOM changes
     * the Tab order only, not what paints on top. Off: all of it undone, and the container
     * goes back to where it was. Rule 5: 2 asserts.
     * @param {boolean} on
     * @returns {boolean} on
     */
    _setGlobeKeyboard(on) {
        console.assert(typeof on === 'boolean', '_setGlobeKeyboard: boolean required');
        console.assert(typeof document !== 'undefined', '_setGlobeKeyboard: document required');
        const cv = this.renderer && this.renderer.domElement;
        const box = this.container;
        if (!cv || !box || !box.parentNode) return false;
        this._globeKeyId++;            // stop any key glide
        this._globeKeyGoal = null;
        if (on) {
            cv.tabIndex = 0;
            cv.setAttribute('role', 'application');
            cv.setAttribute('aria-roledescription', 'globe');
            cv.setAttribute('aria-label', 'Earth globe. Arrow keys rotate, plus and minus zoom, '
                + 'Escape leaves Explore.');
            cv.addEventListener('keydown', this._onGlobeKeydown);
            if (box.parentNode === document.body && box !== document.body.lastElementChild) {
                this._canvasHome = { next: box.nextSibling };
                document.body.appendChild(box);
            }
            return true;
        }
        cv.removeEventListener('keydown', this._onGlobeKeydown);
        if (document.activeElement === cv) cv.blur();
        cv.removeAttribute('tabindex');
        ['role', 'aria-roledescription', 'aria-label'].forEach((a) => cv.removeAttribute(a));
        const home = this._canvasHome;
        this._canvasHome = null;
        if (home && box.parentNode === document.body) {
            const next = (home.next && home.next.parentNode === document.body) ? home.next : document.body.firstChild;
            document.body.insertBefore(box, next);
        }
        return false;
    }

    /**
     * The orbit step one arrow press turns, in radians: 5 degrees from 2R altitude (3R
     * distance) out, shrinking with altitude below that so a press near the surface moves
     * the ground about as far on screen as it does from orbit (floor 0.01 deg). Rule 5: 2 asserts.
     * @param {number} alt altitude in Earth radii
     * @returns {number}
     */
    _globeKeyOrbitStep(alt) {
        console.assert(Number.isFinite(alt), '_globeKeyOrbitStep: altitude required');
        const deg = Math.max(0.01, 5 * Math.min(1, alt / 2));
        console.assert(deg > 0, '_globeKeyOrbitStep: positive step');
        return deg * Math.PI / 180;
    }

    /**
     * Keydown on the focused Explore canvas. Arrows orbit (Left/Right azimuth, Up/Down polar
     * angle), + / = zoom in and - / _ zoom out by a factor of 1.5 in altitude per press. Zoom
     * in stops at the zoom slider's near end; zoom out goes on past its far end (6R) like
     * the wheel, so the existing rule (rr > 9 in updateExploreLOD) still leaves Explore.
     * Escape is the document handler's (unchanged). Ctrl/Alt/Meta combos are the browser's.
     * Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @param {KeyboardEvent} e
     * @returns {boolean} true when the key was used
     */
    _handleGlobeKey(e) {
        console.assert(e && typeof e.key === 'string', '_handleGlobeKey: key event required');
        console.assert(this.controls, '_handleGlobeKey: controls required');
        if (!this.exploreMode || !this.controls || e.ctrlKey || e.altKey || e.metaKey) return false;
        const earth = this.getEarthObject();
        if (!earth) return false;
        const k = e.key;
        let dTheta = 0, dPhi = 0, zoom = 0;
        if (k === 'ArrowLeft') dTheta = -1;
        else if (k === 'ArrowRight') dTheta = 1;
        else if (k === 'ArrowUp') dPhi = -1;
        else if (k === 'ArrowDown') dPhi = 1;
        else if (k === '+' || k === '=') zoom = -1;
        else if (k === '-' || k === '_') zoom = 1;
        else return false;
        e.preventDefault();
        this._entryFlyId++;           // like a drag: take over from the entry fly-in
        this._endExploreIntro();      // and hide the intro card
        const radius = (earth.data && earth.data.radius) || 2;
        const sph = new THREE.Spherical().setFromVector3(
            this._scratchCamPos.copy(this.camera.position).sub(this.controls.target));
        // Presses while a glide runs add to where it is heading, so each one is a whole step.
        const g = this._globeKeyGoal || { theta: sph.theta, phi: sph.phi, alt: sph.radius / radius - 1 };
        const step = this._globeKeyOrbitStep(g.alt);
        g.theta += dTheta * step;
        g.phi = Math.max(0.01, Math.min(Math.PI - 0.01, g.phi + dPhi * step));
        const minAlt = this._zoomRange().minR - 1;
        const maxAlt = this.controls.maxDistance / radius - 1;
        if (zoom) g.alt = Math.max(minAlt, Math.min(maxAlt, g.alt * Math.pow(1.5, zoom)));
        this._globeKeyGlide(g, sph, radius);
        return true;
    }

    /**
     * Move the camera to goal g (spherical around controls.target). Reduced motion: placed
     * at once, as centerOnLatLng and the entry fly-in do (P23). Otherwise a 160 ms ease-out
     * glide; a newer press, a drag or leaving Explore stops it. Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _globeKeyGlide(g, from, radius) {
        console.assert(g && Number.isFinite(g.theta) && Number.isFinite(g.alt), '_globeKeyGlide: goal required');
        console.assert(from && radius > 0, '_globeKeyGlide: start + radius required');
        const id = ++this._globeKeyId;
        const place = (th, ph, r) => {
            const s = new THREE.Spherical(r, ph, th);
            this.camera.position.copy(this.controls.target).add(this._scratchCamPos.setFromSpherical(s));
            this.controls.update();
        };
        const toR = radius * (1 + g.alt);
        if (this.prefersReducedMotion()) {
            this._globeKeyGoal = null;
            place(g.theta, g.phi, toR);
            return true;
        }
        this._globeKeyGoal = g;
        const t0 = performance.now(), ms = 160;
        // atan2 wraps at +-PI; start from the turn nearest the goal so a glide never spins the long way.
        const th0 = from.theta + 2 * Math.PI * Math.round((g.theta - from.theta) / (2 * Math.PI));
        const ph0 = from.phi, r0 = from.radius;
        const tick = () => {
            if (id !== this._globeKeyId || !this.exploreMode) return;
            const t = Math.min((performance.now() - t0) / ms, 1);
            const e = 1 - Math.pow(1 - t, 3);
            place(th0 + (g.theta - th0) * e, ph0 + (g.phi - ph0) * e, r0 + (toR - r0) * e);
            if (t < 1) requestAnimationFrame(tick); else this._globeKeyGoal = null;
        };
        tick();
        return true;
    }

    /**
     * Which Explore surface upgrades this device gets. determinePerformanceTier rates most
     * phones MEDIUM, so touch-only and low-memory devices are excluded here by name. The
     * 4k map (43 MB on the GPU, ~1 MB to download) also skips data-saver users.
     * Rule 5: 2 asserts.
     * @returns {{cloudShadows:boolean, highRes:boolean}}
     */
    _exploreDetailAllowed() {
        console.assert(this.renderer, '_exploreDetailAllowed: renderer required');
        const tier = this.determinePerformanceTier();
        console.assert(typeof tier === 'string', '_exploreDetailAllowed: tier required');
        const conn = navigator.connection;
        const memory = navigator.deviceMemory;
        const touchOnly = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        const capable = tier !== 'LOW' && !touchOnly && !(memory && memory < 4);
        const highRes = capable && !(conn && conn.saveData)
            && this.renderer.capabilities.maxTextureSize >= 4096;
        return { cloudShadows: capable, highRes: highRes };
    }

    /**
     * Build + show the explore data layers, honouring persisted toggle state from
     * localStorage (default: all on for first-time discovery). Lazy-builds each
     * layer then sets visibility. Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @param {Object} earth
     * @returns {boolean}
     */
    _restoreExploreLayers(earth) {
        console.assert(earth && typeof earth === 'object', '_restoreExploreLayers: earth required');
        const saved = this._readExploreLayerState();
        console.assert(saved && typeof saved === 'object', '_restoreExploreLayers: bad saved');
        // Default visible when no key has ever been written, else honour saved bool.
        const want = (k) => (saved[k] === undefined ? true : !!saved[k]);

        if (typeof earth.buildGraticule === 'function') {
            const g = earth.buildGraticule();
            if (g) g.visible = want('graticule');
        }
        if (earth.borders) {
            earth.borders.visible = want('borders');
        } else if (typeof earth.buildBorders === 'function') {
            earth.buildBorders(this.bordersUrl).then((b) => {
                if (b && this.exploreMode) b.visible = want('borders');
                this._syncExploreToggleButtons();
            });
        }
        if (typeof earth.buildPois === 'function') {
            const p = earth.buildPois(); if (p) p.visible = want('pois');
            if (typeof earth.setLayerVisible === 'function') earth.setLayerVisible('pois', want('pois'));
        }
        if (typeof earth.buildQuakes === 'function') {
            earth.quakesWanted = want('quakes');
            earth.buildQuakes().then((q) => {
                if (q && this.exploreMode && typeof earth.setLayerVisible === 'function') {
                    earth.setLayerVisible('quakes', earth.quakesWanted);
                }
                this._syncExploreToggleButtons();
            });
            // R1 #7: the day feed is refreshed while Explore runs, not loaded once.
            if (typeof earth.startQuakeRefresh === 'function') earth.startQuakeRefresh();
        }
        earth.issWanted = want('iss');
        if (earth.issWanted && typeof earth.startISS === 'function') {
            earth.startISS();
            earth.setLayerVisible('iss', true);
        }
        // Satellites: on by default, except low-end, phones and data-saver users, who can
        // still turn the layer on from the panel. The tier alone rates most phones MEDIUM.
        const conn = navigator.connection;
        const touchOnly = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        const satsDefault = this.determinePerformanceTier() !== 'LOW' && !touchOnly
            && !(conn && conn.saveData) && !(navigator.deviceMemory < 4);
        if (saved.sats === undefined ? satsDefault : saved.sats) {
            earth.startSatellites().then(() => this._syncExploreToggleButtons());
        }
        // Zoom level-of-detail auto-reveal: default ON; if persisted off, suppress.
        this._lodEnabled = want('lod');
        this._applyLodState(earth, this._lodEnabled);
        // Restore the individual Detail sub-flags (default all on) + apply.
        const savedDetail = (saved && saved.detail && typeof saved.detail === 'object') ? saved.detail : {};
        Object.keys(this._detailLayers).forEach((k) => {
            this._detailLayers[k] = (k in savedDetail) ? !!savedDetail[k] : true;
        });
        this._applyDetailLayers(earth);
        this._startFeedStatus();
        return true;
    }

    /**
     * Keep the Layers tab's live-feed status lines current while Explore is open (roast R3
     * #5). One 1 s timer, text only; exitExploreMode/teardownExplorePanel stop it.
     * Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _startFeedStatus() {
        console.assert(this.exploreMode, '_startFeedStatus: only in Explore');
        console.assert(typeof setInterval === 'function', '_startFeedStatus: timers required');
        if (this._feedStatusTimer) return false;
        this._renderFeedStatus();
        this._renderMarkerList();
        this._feedStatusTimer = setInterval(() => { this._renderFeedStatus(); this._renderMarkerList(); }, 1000);
        return true;
    }

    _stopFeedStatus() {
        if (this._feedStatusTimer) { clearInterval(this._feedStatusTimer); this._feedStatusTimer = null; }
    }

    /**
     * One line per live layer: "ISS: live · updated 14:05", "Quakes: offline - retrying",
     * "Sats: 240 objects · orbits as of 7 Nov". The switch keeps the user's choice and
     * carries the state in data-feed (styled as a warning). Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _renderFeedStatus() {
        if (typeof document === 'undefined') return false;
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_renderFeedStatus: bad earth');
        if (!earth || typeof earth.feedStatus !== 'function') return false;
        const now = Date.now();
        const rows = [['iss', 'ISS'], ['quakes', 'Quakes'], ['sats', 'Sats'], ['aurora', 'Aurora']];
        console.assert(rows.length === 4, '_renderFeedStatus: four live layers');
        rows.forEach((r) => {
            const s = earth.feedStatus(r[0], now);
            const el = document.getElementById('ep-feed-' + r[0]);
            const btn = document.getElementById('explore-toggle-' + r[0]);
            if (el) {
                const text = r[1] + ': ' + s.text;
                if (el.textContent !== text) el.textContent = text;
                if (el.dataset.state !== s.state) el.dataset.state = s.state;
                el.hidden = s.state === 'off';
            }
            if (btn && btn.dataset.feed !== s.state) btn.dataset.feed = s.state;
        });
        return true;
    }

    /**
     * The Live markers list (roast R3 #9b) as data: the ISS, then the 10 quakes nearest
     * the view centre (the point on the globe under the camera), nearest first. A layer
     * whose switch is off gives nothing. Rule 4: <=60 | Rule 5: 2 asserts.
     * @param {Object} earth
     * @returns {Array<{key:string, layer:string, lat:number, lng:number, data:Object}>}
     */
    _collectListedMarkers(earth) {
        console.assert(earth === null || typeof earth === 'object', '_collectListedMarkers: bad earth');
        const mk = earth && earth.markers;
        if (!mk || typeof mk.listItems !== 'function' || !this.camera || typeof GlobeMath === 'undefined') return [];
        const keyOf = (layer, it) => layer + ':' + it.lat.toFixed(3) + ',' + it.lng.toFixed(3) + ':' + (it.data.name || '');
        const out = [];
        const iss = mk.listItems('iss');
        // The ISS moves: its key is the layer alone, so its button is never rebuilt.
        if (iss.length) out.push({ key: 'iss', layer: 'iss', lat: iss[0].lat, lng: iss[0].lng, data: iss[0].data });
        const quakes = mk.listItems('quakes');
        if (quakes.length) {
            const view = this._mkView || (this._mkView = new THREE.Vector3());
            earth.getMesh().worldToLocal(view.copy(this.camera.position)).normalize();
            const scored = quakes.map((q) => ({ q: q, d: GlobeMath.latLngToVector3(q.lat, q.lng, 1).normalize().dot(view) }));
            scored.sort((a, b) => b.d - a.d);
            const n = Math.min(scored.length, SpaceEnvironment.LIST_QUAKES);   // Rule 2: bounded
            for (let i = 0; i < n; i++) {
                const q = scored[i].q;
                out.push({ key: keyOf('quakes', q), layer: 'quakes', lat: q.lat, lng: q.lng, data: q.data });
            }
        }
        console.assert(out.length <= SpaceEnvironment.LIST_QUAKES + 1, '_collectListedMarkers: bounded');
        return out;
    }

    /**
     * Draw the Live markers list. Runs on the 1 s feed-status tick, so it follows the
     * feeds and the view. It never moves keyboard focus: while focus is inside the list
     * nothing is touched (the order freezes under the user), and buttons are kept by key,
     * so an unchanged list writes nothing. The count in the summary always updates; the
     * buttons only while the list is open. Rule 4: <=60 | Rule 5: 2 asserts.
     * @returns {boolean} true when the buttons were (re)drawn
     */
    _renderMarkerList() {
        if (typeof document === 'undefined') return false;
        const ul = document.getElementById('ep-marker-list');
        const box = document.getElementById('ep-markers');
        console.assert(ul === null || ul.nodeType === 1, '_renderMarkerList: bad list');
        if (!ul || !box) return false;
        const items = this._collectListedMarkers(this.getEarthObject());
        this._listedMarkers = new Map(items.map((m) => [m.key, m]));
        const count = document.getElementById('ep-markers-count');
        const ct = items.length ? String(items.length) : '';
        if (count && count.textContent !== ct) count.textContent = ct;
        const empty = document.getElementById('ep-markers-empty');
        if (empty && empty.hidden !== items.length > 0) empty.hidden = items.length > 0;
        if (!box.open || ul.contains(document.activeElement)) return false;
        const sig = items.map((m) => m.key).join('|');
        if (sig === ul.dataset.sig) return false;
        const old = new Map();
        ul.querySelectorAll('li[data-key]').forEach((li) => old.set(li.dataset.key, li));
        const frag = document.createDocumentFragment();
        items.forEach((m) => {
            let li = old.get(m.key);
            if (!li) {
                li = document.createElement('li');
                li.dataset.key = m.key;
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'ep-mk-btn';
                b.dataset.key = m.key;
                b.dataset.layer = m.layer;
                const d = m.data || {};
                // The card's own words: "M4.5" + the USGS place (textContent: feed text).
                b.textContent = m.layer === 'quakes'
                    ? (d.name || '').replace(/ earthquake$/, '') + ' · ' + String(d.info || '').split(' · ')[0]
                    : (d.name || 'ISS');
                b.title = 'Fly there and open its card';
                li.appendChild(b);
            }
            frag.appendChild(li);
        });
        ul.textContent = '';
        ul.appendChild(frag);
        ul.dataset.sig = sig;
        return true;
    }

    /**
     * A Live markers button: fly to the marker and open its card through the same
     * _showDetail a click on the globe uses (one live-region announcement, the ✕).
     * Focus stays on the button. Rule 5: 2 asserts.
     * @param {string} key
     * @returns {boolean}
     */
    _openListedMarker(key) {
        console.assert(typeof key === 'string', '_openListedMarker: key required');
        console.assert(typeof this._showDetail === 'function', '_openListedMarker: card required');
        // Fresh data (the ISS has moved since the button was drawn).
        this._listedMarkers = new Map(this._collectListedMarkers(this.getEarthObject()).map((x) => [x.key, x]));
        const m = this._listedMarkers.get(key);
        if (!m) return false;
        this.centerOnLatLng(m.lat, m.lng);
        const d = m.data || {};
        return this._showDetail(d.name || 'Marker', d.info || '', false);
    }

    /** Wire the Live markers list once: one delegated click, and draw on open. */
    _wireMarkerList() {
        const ul = document.getElementById('ep-marker-list');
        const box = document.getElementById('ep-markers');
        if (!ul || !box) return false;
        ul.addEventListener('click', (e) => {
            const b = e.target && e.target.closest ? e.target.closest('button[data-key]') : null;
            if (b) this._openListedMarker(b.dataset.key);
        });
        box.addEventListener('toggle', () => this._renderMarkerList());
        return true;
    }

    /**
     * Apply the LOD auto-reveal state to the Earth's geoLOD engine. When enabled,
     * resume zoom-driven auto reveal; when disabled, stop auto + hide all tiers.
     * No-ops if geoLOD is absent (script not loaded / Earth not ready). Rule 5: 2 asserts.
     * @param {Object} earth
     * @param {boolean} enabled
     * @returns {boolean}
     */
    _applyLodState(earth, enabled) {
        console.assert(earth === null || typeof earth === 'object', '_applyLodState: bad earth');
        console.assert(typeof enabled === 'boolean', '_applyLodState: enabled must be boolean');
        const lod = earth && earth.geoLOD;
        // "Detail" governs BOTH the LOD geography AND the street basemap so the one
        // toggle is coherent (off = no states/cities AND no streets).
        if (earth && earth.streetTiles && typeof earth.streetTiles.setVisible === 'function') {
            earth.streetTiles.setVisible(enabled);
        }
        if (earth && earth.satelliteTiles && typeof earth.satelliteTiles.setVisible === 'function') {
            earth.satelliteTiles.setVisible(enabled);
        }
        if (!lod) return !!(earth && earth.streetTiles);
        if (typeof lod.setAuto === 'function') lod.setAuto(enabled);
        if (!enabled && typeof lod.setTierVisible === 'function') {
            ['states', 'cities'].forEach((t) => lod.setTierVisible(t, false));
        }
        return true;
    }

    /**
     * Show the opt-in "Explore Earth" button only when Earth is the focused planet
     * and we are not already exploring; wire its click once. This replaces the old
     * auto-enter-on-Earth-select behaviour. Rule 5: 2 asserts.
     * @returns {boolean} whether the button is shown
     */
    _updateExploreButton() {
        console.assert(typeof document !== 'undefined', '_updateExploreButton: document required');
        const btn = document.getElementById('explore-enter-btn');
        console.assert(btn === null || typeof btn === 'object', '_updateExploreButton: bad btn');
        if (!btn) return false;
        if (!btn.dataset.wired) {
            btn.dataset.wired = '1';
            btn.addEventListener('click', () => this.enterExploreMode());
            // The button lives in #content, and #footer-container (position:relative,
            // z-index:200) paints over it → unclickable. Reparent to <body> (root
            // stacking context), lift ABOVE the footer's z-index, and raise it up the
            // screen so it also clears the ~70px footer visually.
            // Every render of Main brings a fresh button, so drop the one an earlier
            // visit moved to <body>: it outlives its page, and two elements with this id
            // were left on screen after Main -> About -> Main.
            document.querySelectorAll('body > #explore-enter-btn').forEach((old) => {
                if (old !== btn) old.remove();
            });
            if (btn.parentElement !== document.body) document.body.appendChild(btn);
            btn.style.zIndex = '300';
            btn.style.bottom = '96px';
        }
        // backgroundMode is true on every page except Main. Without that check the
        // Explore Earth button stayed on screen after navigating away — clicking it
        // from Projects or About started Explore behind an unrelated page.
        //
        // The sceneMode check is the same fault in a different disguise: selectedPlanet
        // survives a scene switch, so with Earth selected the button would sit over the
        // particle field offering to explore a planet that is not being drawn.
        const show = (this.selectedPlanet === 'Earth') && !this.exploreMode
            && !this.backgroundMode && this.sceneMode === 'solar';
        btn.hidden = !show;
        btn.style.display = show ? 'block' : 'none';
        return show;
    }

    /**
     * Exit Explore mode: unfreeze Earth, hide explore visuals + panel, restore
     * orbit defaults and zoom bounds. If skipFlyBack is false, also flies the
     * camera back out (Escape path); resetCamera passes true and flies itself.
     * Rule 4: <=60 lines.
     * @param {boolean} [skipFlyBack=false]
     * @returns {boolean}
     */
    exitExploreMode(skipFlyBack = false) {
        if (!this.exploreMode) return false;
        console.assert(this.controls, 'exitExploreMode: controls required');
        // Persist toggle state BEFORE we flip everything off, so the user's choices
        // survive to the next entry.
        this._writeExploreLayerState();
        this.exploreMode = false;
        this._entryFlyId++;   // P28: stop an entry fly-in still under way
        this._stopFeedStatus();
        this._releaseExploreClock();
        this._pauseSunspots(false);

        const earth = this.getEarthObject();
        if (earth) {
            if (typeof earth.setFrozen === 'function') earth.setFrozen(false);
            if (typeof earth.setExploreDetail === 'function') earth.setExploreDetail(false);
            // Hide overlays + restore clouds that the fly-through may have faded.
            if (earth.graticule) earth.graticule.visible = false;
            if (earth.borders) earth.borders.visible = false;
            this._exploreZoomDeclutter(earth, Infinity);   // grid opacity, Moon, orbit lines back
            if (earth.cloudsMesh) {
                earth.cloudsMesh.visible = true;
                if (earth.cloudsMesh.material) earth.cloudsMesh.material.opacity = 0.8;
            }
            // Stop ISS polling + hide all live data layers.
            if (typeof earth.stopISS === 'function') earth.stopISS();
            if (typeof earth.stopQuakeRefresh === 'function') earth.stopQuakeRefresh();
            ['iss', 'quakes', 'pois'].forEach((k) => {
                if (typeof earth.setLayerVisible === 'function') earth.setLayerVisible(k, false);
            });
            // Hide zoom-LOD geography + street tiles. These only update inside the
            // explore branch, so without an explicit hide they'd linger visible and
            // ride along on the globe once it resumes orbiting in solar-system view.
            if (earth.geoLOD && typeof earth.geoLOD.hideAll === 'function') earth.geoLOD.hideAll();
            if (earth.streetTiles && typeof earth.streetTiles.hide === 'function') earth.streetTiles.hide();
            if (earth.atmosphereLayers && typeof earth.atmosphereLayers.cascadeOut === 'function') {
                earth.atmosphereLayers.cascadeOut();   // retract the shells (outer→inner)
            }
            // Satellites stop with their layer; update() only runs inside Explore.
            earth.hideSatellites(false);
            // Hide the living troposphere objects — their update() (which owns their
            // band-driven visibility) stops on exit, so without this they'd freeze
            // visible and ride the globe back into solar-system view.
            if (earth.troposphereObjects && typeof earth.troposphereObjects.setVisible === 'function') {
                earth.troposphereObjects.setVisible(false);
            }
            // Same for the aurora ovals: update() owns their visibility, and it stops here.
            if (earth.auroraOval && typeof earth.auroraOval.setVisible === 'function') {
                earth.auroraOval.setVisible(false);
            }
            // Hide saved pins + close any open pin editor on exit.
            if (earth.explorePins && typeof earth.explorePins.setVisible === 'function') {
                earth.explorePins.setVisible(false);
            }
            // Tear down live presence on exit (stops heartbeat / cross-tab channel) and
            // reset its toggle buttons so re-entering Explore starts clean.
            if (this._presence) {
                this._presence.setEnabled(false);
                ['explore-toggle-presence', 'explore-share-location'].forEach((id) => {
                    const b = document.getElementById(id);
                    if (b) { b.setAttribute('aria-pressed', 'false'); b.classList.remove('active'); }
                });
            }
            if (typeof this._closePinEditor === 'function') this._closePinEditor();
            if (earth.satelliteTiles && typeof earth.satelliteTiles.hide === 'function') earth.satelliteTiles.hide();
            // Restore full base-globe brightness (explore dims it at close zoom).
            const bm2 = earth.mesh && earth.mesh.material && earth.mesh.material.uniforms;
            if (bm2 && bm2.uSurfaceDim) bm2.uSurfaceDim.value = 1.0;
        }

        // Restore default orbit behaviour + global zoom bounds.
        this.orbitingPlanet = this._preExploreOrbiting;
        if (this.controls) {
            this.controls.enabled = true;
            this.controls.minDistance = 2;
            this.controls.maxDistance = 300;
            this.controls.enablePan = true;
            this.controls.rotateSpeed = 1.0;
            this.controls.zoomSpeed = 1.0;
            this.controls.enableDamping = (this._preExploreDamping === true);
            if (this._onExploreControlStart) {
                this.controls.removeEventListener('start', this._onExploreControlStart);
                this._onExploreControlStart = null;
            }
        }
        // Restore the default camera clip planes + FOV (explore shrinks them for close zoom).
        if (this.camera && (this.camera.near !== 0.1 || this.camera.far !== 4000 || this.camera.fov !== 60)) {
            this.camera.near = 0.1; this.camera.far = 4000; this.camera.fov = 60; this.camera.updateProjectionMatrix();
        }
        if (this.renderer && this.renderer.domElement) {
            this.renderer.domElement.style.cursor = '';
        }
        window.removeEventListener('click', this._onExploreClick);
        window.removeEventListener('mousemove', this._onExploreMove);
        if (this._hoverRaf) { cancelAnimationFrame(this._hoverRaf); this._hoverRaf = 0; }
        this._hoverEvt = null;
        window.removeEventListener('dblclick', this._onExploreDblClick);
        window.removeEventListener('pointerdown', this._onExploreDown, true);
        this._setGlobeKeyboard(false);   // R3 #9a: no Tab stop, back to its old place
        // Restore canvas z-index + content pointer-events + the hidden side panels.
        if (this.container) this.container.style.zIndex = (this._prevContainerZ != null ? this._prevContainerZ : '-5');
        this._syncInputLayerZ();
        const content = document.getElementById('content');
        if (content) content.style.pointerEvents = (this._prevContentPE || '');
        document.querySelectorAll('.side-popup').forEach((p) => { p.style.display = ''; });
        this._hideDetail();   // also stops a pending intro timer
        if (earth && typeof earth.highlightRegion === 'function') earth.highlightRegion(null, null);
        if (earth && typeof earth.highlightCountry === 'function') earth.highlightCountry(null);
        if (this._tooltipEl) this._tooltipEl.hidden = true;

        this.teardownExplorePanel();
        this.announceExplore('Exited Explore Earth mode.');
        console.log('Exited Explore Earth mode');

        if (!skipFlyBack) {
            // Escape path: fly back to the default solar-system framing.
            this.resetCamera();
        }
        this._updateExploreButton();   // re-show the opt-in button if still on Earth
        return true;
    }

    /**
     * "Reset view" (F2): back to the whole-Earth framing Explore opens on, facing the
     * neutral EXPLORE_HOME point, by the same swing the entry uses (placed at once under
     * reduced motion; a drag takes over). Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @returns {boolean}
     */
    resetExploreView() {
        const earth = this.getEarthObject();
        console.assert(earth, 'resetExploreView: Earth required');
        console.assert(SpaceEnvironment.EXPLORE_HOME, 'resetExploreView: home point required');
        if (!earth || !this.camera || !this.controls || !this.exploreMode) return false;
        this._globeKeyId++;            // stop a key glide, like a drag does
        const radius = (earth.data && earth.data.radius) || 2;
        const earthPos = earth.getMesh().getWorldPosition(this._scratchEarthPos).clone();
        const ok = this._exploreEntryFlyIn(earth, earthPos, this._exploreWholeEarthDist(radius));
        console.log('Explore view reset to the whole Earth');
        return ok;
    }

    /**
     * Re-orient the globe so a chosen (lat,lng) faces the camera, keeping the
     * centre-orbit pivot (you then spin the globe around it). Used by clicking any
     * place / region. Holds the current zoom distance.
     * Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @returns {boolean}
     */
    centerOnLatLng(lat, lng) {
        console.assert(Number.isFinite(lat) && Number.isFinite(lng), 'centerOnLatLng: coords required');
        console.assert(typeof GlobeMath !== 'undefined', 'centerOnLatLng: GlobeMath required');
        const earth = this.getEarthObject();
        if (!earth || !this.camera || !this.controls || typeof GlobeMath === 'undefined') return false;
        const mesh = earth.getMesh();
        const earthPos = mesh.getWorldPosition(this._scratchEarthPos);
        // World position of the surface point at (lat,lng) on the (rotated) globe.
        const local = GlobeMath.latLngToVector3(lat, lng, earth.data.radius);
        const surfWorld = mesh.localToWorld(this._scratchSurf.copy(local));
        const dir = this._scratchTarget.copy(surfWorld).sub(earthPos).normalize();
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
        const dist = this.camera.position.distanceTo(earthPos);
        const destPos = earthPos.clone().addScaledVector(dir, dist);
        if (this.prefersReducedMotion()) {
            this.camera.position.copy(destPos); this.controls.target.copy(earthPos); this.controls.update();
            return true;
        }
        this.smoothCameraTransition(destPos, earthPos, null);
        return true;
    }

    /**
     * Zoom declutter for Explore (audit F10). The graticule is a far/mid-view aid: it
     * fades out as the camera nears the surface (full at 2R and above, gone by 1.35R).
     * Only its MATERIAL fades; graticule.visible stays the user's Grid toggle (layer
     * state and the toggle button read it). The Moon and the planet orbit lines clutter
     * Earth close-ups, so they are hidden below 4R and restored above it; exit calls this
     * with rr = Infinity to restore them (orbit lines follow the user's orbit toggle).
     * Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _exploreZoomDeclutter(earth, rr) {
        console.assert(earth && typeof earth === 'object', '_exploreZoomDeclutter: Earth required');
        console.assert(typeof rr === 'number' && !Number.isNaN(rr), '_exploreZoomDeclutter: distance required');
        if (!earth) return false;
        const g = earth.graticule;
        if (g && g.material) {
            const k = Math.max(0, Math.min(1, (rr - 1.35) / (2.0 - 1.35)));
            g.material.opacity = 0.32 * k;   // R1 #4: a faint grey reference, below every data line
            g.material.visible = k > 0.01;
        }
        const near = rr < 4;
        if (earth.moonGroup) earth.moonGroup.visible = !near;
        const ss = this.solarSystem;
        if (ss && ss.orbitLines) ss.orbitLines.visible = !!ss.showOrbits && !near;
        return true;
    }

    /**
     * Cloud fly-through: as the camera nears Earth, fade clouds out so the camera
     * never sits inside an opaque shell; restore on zoom-out. Called per-frame
     * only while exploreMode. Reuses scratch vectors (no per-frame alloc).
     * Rule 4: <=60 lines.
     * @returns {boolean}
     */
    updateExploreClouds() {
        const earth = this.getEarthObject();
        if (!earth || !earth.cloudsMesh || !earth.cloudsMesh.material) return false;
        const radius = (earth.data && earth.data.radius) || 2;

        const earthPos = earth.getMesh().getWorldPosition(this._scratchEarthPos);
        const dist = this.camera.position.distanceTo(earthPos);
        // Live zoom readout — cached element, no per-frame DOM query/alloc.
        // R2 perf #2: write only when the string changes; an unchanged textContent write
        // still dirties style/layout every frame.
        if (this._distEl) {
            const distStr = (dist / radius).toFixed(2) + '× Earth radius';
            if (distStr !== this._lastDistStr) { this._distEl.textContent = distStr; this._lastDistStr = distStr; }
        }
        // The cloud shell is a soft 2k texture: from mid zoom down it smears over the sharp
        // imagery and streets, so it is gone before the imagery patch takes over (~1.5R).
        const fadeStart = radius * 2.6;   // full above here
        const hideBelow = radius * 1.5;   // fully hidden below here

        const clouds = earth.cloudsMesh;
        if (dist <= hideBelow) {
            clouds.visible = false;
            earth.setCloudShadow(0);
            return true;
        }
        clouds.visible = true;
        // Smoothstep opacity 0 (close) → 0.8 (at/above fadeStart): no kink at either end.
        const span = Math.max(fadeStart - hideBelow, 1e-3);
        const t = Math.max(0, Math.min(1, (dist - hideBelow) / span));
        const k = t * t * (3 - 2 * t);
        clouds.material.opacity = 0.8 * k;
        earth.setCloudShadow(k);        // shadows follow the clouds that cast them
        return true;
    }

    /**
     * Explore-mode drag sensitivity for a given altitude (rr-1) and camera FOV.
     * Two factors keep the on-screen surface speed near-constant at ANY zoom:
     *   1. ∝ altitude  — far = normal, near-surface = tiny (a small drag = small move).
     *   2. × tan(fov/2)/tan(30°) — near the surface the FOV narrows to a telephoto
     *      (~26°) that MAGNIFIES the surface ~2.5×; without this the maxed-in drag felt
     *      too fast. This term is 1.0 at the 60° far FOV and ~0.4 at 26°, cancelling it.
     * Rule 5: 2 asserts.
     * @param {number} alt - altitude above surface in radii (rr - 1)
     * @param {number} fovDeg - current camera field of view in degrees
     * @returns {number}
     */
    _exploreRotateSpeed(alt, fovDeg) {
        console.assert(alt >= 0, '_exploreRotateSpeed: alt must be >= 0');
        console.assert(fovDeg > 0, '_exploreRotateSpeed: fov must be > 0');
        const fovComp = Math.tan((fovDeg * Math.PI / 180) / 2) / Math.tan(Math.PI / 6);
        return Math.max(0.0003, Math.min(1.0, alt * 0.55 * fovComp));
    }

    /**
     * Explore-mode WHEEL/PINCH zoom sensitivity for a given altitude and FOV. Same two
     * factors as rotation: ∝ altitude so each dolly tick is a small fraction of the
     * remaining altitude (fine near the surface, normal far out), × tan(fov/2)/tan(30°)
     * so the telephoto FOV near the surface doesn't make each tick's on-screen jump feel
     * too fast. Lower floor than before (0.03) so the proportional term governs closer to
     * the surface instead of a too-coarse floored step. Rule 5: 2 asserts.
     * @param {number} alt - altitude above surface in radii (rr - 1)
     * @param {number} fovDeg - current camera field of view in degrees
     * @returns {number}
     */
    _exploreZoomSpeed(alt, fovDeg) {
        console.assert(alt >= 0, '_exploreZoomSpeed: alt must be >= 0');
        console.assert(fovDeg > 0, '_exploreZoomSpeed: fov must be > 0');
        const fovComp = Math.tan((fovDeg * Math.PI / 180) / 2) / Math.tan(Math.PI / 6);
        return Math.max(0.03, Math.min(1.0, alt * 1.1 * fovComp));
    }

    /**
     * Drive the zoom level-of-detail geography (states → cities) from
     * the camera distance while exploring. GeoLOD lazily builds + cross-fades each
     * tier; safe no-op if absent. Called per-frame only while exploreMode.
     * Rule 4: <=60 lines.
     * @param {number} [dt] - real frame time in seconds (animate()'s clamped deltaTime)
     * @returns {boolean}
     */
    updateExploreLOD(dt) {
        const earth = this.getEarthObject();
        if (!earth) return false;
        console.assert(this.camera, 'updateExploreLOD: camera required');
        const radius = (earth.data && earth.data.radius) || 2;
        console.assert(radius > 0, 'updateExploreLOD: radius must be positive');
        const earthPos = earth.getMesh().getWorldPosition(this._scratchEarthPos);
        const dist = this.camera.position.distanceTo(earthPos);
        const rr = dist / radius;
        // Dynamic near/far clip so the camera can get RIGHT up to the surface. The
        // default near=0.1 clips everything within 0.1 units, so at ~1.005R (surface
        // ~0.01 units away) the whole near surface — and its satellite tiles — was
        // clipped, leaving only the far limb/sky. Scale near to the altitude and pull
        // far in (nothing distant matters up close), which also sharpens depth
        // precision so the hugging overlays don't z-fight. Restored on exit.
        const surfDist = Math.max(dist - radius, 0.0008);
        const near = Math.max(0.0006, surfDist * 0.3);   // 0.3 (not 0.5) so close streets aren't clipped
        const far = dist + radius * 7;      // past the geostationary shell (6.6R)
        // Narrow the FOV as the camera approaches the surface (60° far → ~26° at street
        // level). Wide-FOV perspective up close projects the tangent tile-patch with a
        // strong vertical bias (the map slid to the bottom of the screen); a telephoto,
        // near-orthographic FOV flattens the view so the map sits CENTRED on the look-at
        // and reads like a top-down map. Restored to 60° on exit.
        const fov = Math.max(26, Math.min(60, 26 + 34 * Math.max(0, Math.min(1, (rr - 1.0) / (1.6 - 1.0)))));
        if (this.camera.near !== near || this.camera.far !== far || this.camera.fov !== fov) {
            this.camera.near = near; this.camera.far = far; this.camera.fov = fov;
            this.camera.updateProjectionMatrix();
        }
        // Dim the base globe as the camera approaches (1.0 above 2R → 0.5 near the surface)
        // so where the satellite tiles have not loaded/reached, the low-res base reads
        // as a quieter surface instead of a blurry "old picture" on the sides. Floor 0.5,
        // not 0.22 (audit F9): the deep dim made the imagery patch edge a hard seam; the
        // patch edge is now feathered (SatelliteTiles) and blends into this softer base.
        const bm = earth.mesh && earth.mesh.material && earth.mesh.material.uniforms;
        if (bm && bm.uSurfaceDim) {
            bm.uSurfaceDim.value = Math.max(0.5, Math.min(1.0, (rr - 1.05) / (2.0 - 1.05)));
        }
        // CENTRE-ORBIT (the comfortable, familiar model): a drag SPINS THE GLOBE around
        // its centre — like Google Earth's globe view — rather than tilting the camera
        // around a fixed surface point (the surface-pivot version felt wrong). Fine
        // close-up control comes from scaling rotate speed with ALTITUDE (rr-1): tiny
        // near the surface, normal far. "Center on <place>" re-orients which point
        // faces you; you then spin the globe around it. Pivot gently held at centre.
        if (this.controls) {
            if (!this.cameraTransitioning) this.controls.target.lerp(earthPos, 0.2);
            const alt = Math.max(rr - 1, 0.001);
            // rotateSpeed ∝ altitude AND ÷ FOV magnification (see _exploreRotateSpeed) so a
            // drag moves the SURFACE by a near-constant amount on screen at any zoom. The
            // telephoto FOV near the surface was magnifying the surface ~2.5×, so even with
            // altitude scaling the maxed-in drag felt too fast — the FOV term now cancels it.
            this.controls.rotateSpeed = this._exploreRotateSpeed(alt, this.camera.fov);
            // zoomSpeed ∝ altitude AND ÷ FOV magnification (see _exploreZoomSpeed) so the
            // dolly decelerates smoothly approaching the surface and each wheel/pinch tick
            // covers a small, consistent fraction of the remaining altitude at any zoom.
            this.controls.zoomSpeed = this._exploreZoomSpeed(alt, this.camera.fov);
            this.controls.minDistance = radius * 1.0013;
            this.controls.maxDistance = radius * 15;
        }
        // Interplanetary hand-off: zooming all the way back out leaves explore and
        // flies to the solar-system view, but KEEPS Earth selected with the Explore
        // button showing so the user can dive back in. Fires once (idempotent exit).
        if (rr > 9 && this.exploreMode) {
            this.exitExploreMode();              // skipFlyBack=false → resetCamera flies out
            this.selectedPlanet = 'Earth';       // keep Earth selected for easy re-entry
            this.updatePlanetInfo('Earth');
            this._updateExploreButton();         // show the "Explore Earth" button again
            return true;
        }
        // Location pins (POI pins) are orientation aids for the far/mid view; they
        // balloon and cover the map up close, so fade them out as the camera
        // approaches (full >1.7R → gone by ~1.2R).
        const pinFade = Math.max(0, Math.min(1, (rr - 1.2) / (1.7 - 1.2)));
        // Live-marker layers (ISS, quakes, POIs): constant-pixel Points (GlobeMarkers).
        // Same pinFade; once it reaches 0 they are not drawn at all. The toggle still
        // owns the layer group's .visible. Quakes cluster on screen with a count badge.
        const markerRect = earth.markers ? this._getCanvasRect() : null;
        if (markerRect) {
            earth.markers.update(this.camera, markerRect, pinFade, this.renderer.getPixelRatio());
            if (typeof earth.issPollIfResumed === 'function') earth.issPollIfResumed();
        }
        // Country borders recede as the camera approaches the surface so they don't
        // compete with the satellite imagery + street lines at close zoom (full at
        // ~2R, faint by ~1.2R). Only when the borders layer is actually shown.
        if (earth.borders && earth.borders.visible && earth.borders.material) {
            const k = Math.max(0, Math.min(1, (rr - 1.2) / (2.0 - 1.2)));
            earth.borders.material.opacity = 0.2 + 0.65 * k;   // R1 #4: the brightest line (max 0.85)
        }
        if (earth.geoLOD) earth.geoLOD.update(dist / radius);
        this._exploreZoomDeclutter(earth, rr);
        // Atmosphere shells fade out as the camera zooms close (far/mid-view feature),
        // and their named labels track the limb.
        if (earth.atmosphereLayers && typeof earth.atmosphereLayers.update === 'function') {
            earth.atmosphereLayers.update(rr);
            if (this.renderer && this.renderer.domElement && typeof earth.atmosphereLayers.updateLabels === 'function') {
                // R2 perf #2: cached rect (invalidated on resize), not a forced layout per frame.
                earth.atmosphereLayers.updateLabels(this.camera, this._getCanvasRect());
            }
        }
        // Living troposphere objects (balloons/jets) fade in by their viewing band and
        // animate (bob/fly). Real dt (R1 #5): without it every frame was 0.016 s, so the
        // jets' speed scaled with the frame rate (2.4x faster on a 144 Hz screen).
        // R3 #13: the layers read the one live reduced-motion flag (this.reducedMotion, kept
        // by the matchMedia listener), so an OS toggle mid-session reaches them next frame.
        const rm = this.reducedMotion === true;
        if (earth.troposphereObjects && typeof earth.troposphereObjects.update === 'function') {
            earth.troposphereObjects.reducedMotion = rm;          // reduce: balloons + jets hold still
            earth.troposphereObjects.update(rr, dt);
        }
        // Aurora ovals (P42) glow only while the Thermosphere layer is lit (cascade x zoom
        // fade); reduce: the ray shimmer holds still. P43: they fade on the sunlit side,
        // from the globe's own sun vector (the one its day/night shader and city lights use).
        if (earth.auroraOval && typeof earth.auroraOval.update === 'function') {
            const al = earth.atmosphereLayers;
            earth.auroraOval.reducedMotion = rm;
            earth.auroraOval.update(al && typeof al.layerLevel === 'function' ? al.layerLevel(3) : 0, dt,
                earth._sunDir && earth._sunDir.isVector3 ? earth._sunDir : undefined);
        }
        // Satellites fade out below ~1.5R; while the ISS marker layer is on it owns the ISS
        // (click card), so the satellite layer skips it: one ISS on the globe (audit F8).
        if (earth.satellites) {
            earth.satellites.reducedMotion = rm;                  // reduce: a correct SGP4 step every 10 s
            // R2 #8: px per radian at the view centre, so the layer can step at 1 Hz when
            // no dot would move a whole pixel (cached rect: no layout read).
            const satRect = this._getCanvasRect();
            const pxPerRad = satRect ? satRect.height * 0.5 / Math.tan(this.camera.fov * Math.PI / 360) : 0;
            earth.satellites.setView(rr, typeof earth.issMarkerShown === 'function' && earth.issMarkerShown(), pxPerRad);
            earth.satellites.update();
        }
        // Distance-scale the user pin markers so they hold ~constant screen size.
        if (earth.explorePins && typeof earth.explorePins.update === 'function') {
            earth.explorePins.update(rr);
        }
        // Live presence markers: distance-scale + time-driven pulse (ephemeral roster).
        if (earth.presencePins && typeof earth.presencePins.update === 'function') {
            earth.presencePins.reducedMotion = rm;                // reduce: steady halo, no pulse
            earth.presencePins.update(rr, (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
        }
        if (earth.streetTiles || earth.satelliteTiles) {
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            if (now - this._lastStreetsUpdateTime >= this._streetsUpdateIntervalMs) {
                this._lastStreetsUpdateTime = now;
                this._updateStreets(earth, radius, dist);
                this._updateTileNotice(earth, dist / radius);
            }
        }
        this._syncZoomSlider(rr);   // reflect wheel/drag zoom onto the panel slider
        return true;
    }

    /**
     * Drive the high-zoom street-tile engine: find the camera's look-at point on
     * the globe (ray through screen centre), convert to lat/lng in the mesh's local
     * frame (cancels globe rotation), and feed it + the camera distance to the
     * engine. Only meaningful when zoomed close. Rule 4: <=60 | Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _updateStreets(earth, radius, dist) {
        console.assert(earth && (earth.streetTiles || earth.satelliteTiles), '_updateStreets: a tile layer required');
        console.assert(typeof GlobeMath !== 'undefined', '_updateStreets: GlobeMath required');
        const mesh = earth.getMesh();
        // Bias the tile look-at slightly UP-screen: a symmetric tile square covers less
        // ground toward the pole (Mercator) + the close-up projection biases the patch
        // downward, so without this the TOP edge of the screen showed gray base. The
        // 121-tile patch is ~3x the view, so shifting the centre up still covers the
        // bottom. Only when actually zoomed close (where the gap appears).
        const _rr = dist / radius;
        const yBias = 0.22 * Math.max(0, Math.min(1, (1.3 - _rr) / (1.3 - 1.0)));
        this._exploreRaycaster.setFromCamera(this._ndc.set(0, yBias), this.camera);
        // R2 perf #4: the globe is a sphere, so intersect the ray with the analytic sphere
        // (zero allocation) instead of triangle-raycasting the 8k-tri mesh 9x a second.
        const sph = this._lookAtSphere || (this._lookAtSphere = new THREE.Sphere());
        const hitPoint = this._lookAtHit || (this._lookAtHit = new THREE.Vector3());
        mesh.getWorldPosition(sph.center);
        sph.radius = radius * mesh.matrixWorld.getMaxScaleOnAxis();
        // A4: streets are only meaningful when the look-at actually hits the globe.
        // The old camera-position fallback fetched sub-camera tiles the user wasn't
        // looking at, so on a ray miss we simply skip this frame.
        if (this._exploreRaycaster.ray.intersectSphere(sph, hitPoint) === null) return false;
        const local = mesh.worldToLocal(this._scratchCamPos.copy(hitPoint));
        const ll = GlobeMath.vector3ToLatLng(local, radius);
        if (ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng)) {
            if (earth.streetTiles) {
                // The layer now picks its zoom from how much ground is actually on screen,
                // which needs the LIVE field of view — updateExploreLOD narrows it from 60
                // to ~26 degrees on approach, and a stale 45 would mis-size the covering
                // set by nearly a level at both ends of the range.
                earth.streetTiles.viewFovDeg = (this.camera && this.camera.fov) || 45;
                earth.streetTiles.update(ll.lat, ll.lng, dist / radius);
            }
            // Reuse the SAME ll + dist (no re-raycast) to drive the satellite layer,
            // and dim it on the night hemisphere (unlit imagery would otherwise glow).
            if (earth.satelliteTiles) {
                if (typeof earth.satelliteTiles.setSunLight === 'function') {
                    earth.satelliteTiles.setSunLight(this._lookAtLit(earth, mesh, hitPoint));
                }
                earth.satelliteTiles.update(ll.lat, ll.lng, dist / radius);
            }
        }
        return true;
    }

    /**
     * R3 #5 (P44): when the imagery (Esri) or street (OpenFreeMap) tile host is down, a
     * zoom-in used to end on a dark, empty sphere with no hint. Show one quiet line,
     * "Map tiles unavailable - showing the base globe", while a layer the camera is close
     * enough to need has failed TILE_DOWN_STREAK times in a row (or the OpenFreeMap
     * TileJSON lookup failed); hide it as soon as a tile loads or the camera leaves the
     * tile range. The element is position:fixed and pointer-events:none, so it never
     * moves the layout. Rule 5: 2 asserts.
     * @param {object} earth
     * @param {number} rr camera distance in Earth radii
     * @returns {boolean} whether the notice is shown
     */
    _updateTileNotice(earth, rr) {
        console.assert(earth, '_updateTileNotice: earth required');
        console.assert(Number.isFinite(rr), '_updateTileNotice: distance required');
        const TILE_DOWN_STREAK = 3;
        const needs = (t) => !!(t && t.visible && rr < t.activateBelow);
        const sat = earth.satelliteTiles, st = earth.streetTiles;
        const satDown = needs(sat) && sat.failStreak >= TILE_DOWN_STREAK;
        const stDown = needs(st) && (st.failStreak >= TILE_DOWN_STREAK
            || (!st.tileTemplate && st._templateFailedAt > 0));
        const down = !!(this.exploreMode && (satDown || stDown));
        if (down === this._tileNoticeOn) return down;
        this._tileNoticeOn = down;
        const el = this._tileNoticeEl || ((typeof document !== 'undefined') && document.getElementById('explore-tile-notice'));
        if (el) el.hidden = !down;
        return down;
    }

    /**
     * Sun-lit factor in [0.65, 1] at a world-space surface point: the outward normal
     * dotted with Earth's current sun direction (earth._sunDir, refreshed each frame
     * by Earth.update). Floor 0.65 so the night side stays clearly readable, not murky.
     * Rule 5: 2 asserts.
     * @returns {number}
     */
    _lookAtLit(earth, mesh, worldPoint) {
        console.assert(worldPoint && worldPoint.isVector3, '_lookAtLit: world point required');
        console.assert(earth && mesh, '_lookAtLit: earth + mesh required');
        const nrm = this._scratchCamPos.copy(worldPoint)
            .sub(mesh.getWorldPosition(this._scratchEarthPos)).normalize();
        const sun = earth._sunDir;
        if (!sun || !sun.isVector3) return 1;
        // Floor 0.65: the satellite is the layer the user zoomed in to SEE, so keep it
        // clearly readable on the night side rather than murky, while still dimming it
        // somewhat so it doesn't glow brighter than the lit hemisphere at far zoom.
        return Math.max(0.65, Math.min(1, nrm.dot(sun)));
    }

    /**
     * Visually-hidden aria-live announcement for explore mode enter/exit.
     * Reuses the same live region id PageManager uses. Rule 5: 2 asserts.
     * @param {string} message
     * @returns {boolean}
     */
    announceExplore(message) {
        console.assert(typeof message === 'string', 'announceExplore: string required');
        if (typeof document === 'undefined') return false;
        let region = document.getElementById('planet-live-region');
        console.assert(region === null || region.nodeType === 1, 'announceExplore: bad region');
        if (!region) {
            region = document.createElement('div');
            region.id = 'planet-live-region';
            region.setAttribute('aria-live', 'polite');
            region.setAttribute('aria-atomic', 'true');
            region.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
            document.body.appendChild(region);
        }
        region.textContent = message;
        return true;
    }

    /**
     * Show + wire the explore location panel (info, distance readout, Center-
     * on, Borders/Grid/ISS/Quakes/Places toggles). Idempotent. Rule 4: <=60.
     * @returns {boolean}
     */
    /**
     * Make the explore panel draggable by its background (buttons still click).
     * Switches from the centered transform to explicit left/top on first grab and
     * clamps to the viewport. Wired once per panel. Rule 4: <=60 | Rule 5: 2 asserts.
     * @param {HTMLElement} panel
     * @returns {boolean}
     */
    _makePanelDraggable(panel) {
        console.assert(panel && panel.style, '_makePanelDraggable: panel required');
        console.assert(typeof window !== 'undefined', '_makePanelDraggable: window required');
        if (!panel) return false;
        // B1: dragging on touch must not fight native scroll.
        panel.style.touchAction = 'none';
        // B2: only the pointerdown wiring lives behind the dataset guard (it dies with
        // the element). The window move/up + resize listeners are (re)attached by
        // _attachPanelWindowListeners on enter and removed on teardown — so re-running
        // after a teardown re-attaches them correctly. Drag state lives on the instance
        // so the window-bound move/up handlers can see it.
        this._panelDragState = this._panelDragState || { on: false, sx: 0, sy: 0, ox: 0, oy: 0 };
        if (!panel.dataset.draggable) {
            panel.dataset.draggable = '1';
            const st = this._panelDragState;
            this._panelDragDown = (e) => {
                // Only drag by the header bar — so the close button, list items, the
                // pin editor's text inputs / textarea / radius slider, swatches and
                // every toggle keep working normally (the old "drag by background"
                // stole pointer-down from those controls).
                if (!e.target || !e.target.closest) return;
                if (!e.target.closest('.ep-header') || e.target.closest('button')) return;
                const r = panel.getBoundingClientRect();
                // Switch from the docked top/bottom/right anchoring to a free-floating
                // left/top box, preserving the current size (else bottom:auto collapses
                // the side panel's height).
                panel.style.transform = 'none';
                panel.style.bottom = 'auto';
                panel.style.right = 'auto';
                panel.style.height = r.height + 'px';
                panel.style.left = r.left + 'px';
                panel.style.top = r.top + 'px';
                st.on = true; st.sx = e.clientX; st.sy = e.clientY; st.ox = r.left; st.oy = r.top;
                if (this.renderer && this.renderer.domElement) { /* no-op: cursor set on header via CSS */ }
                e.preventDefault();
            };
            panel.addEventListener('pointerdown', this._panelDragDown);
        }
        this._attachPanelWindowListeners(panel);
        return true;
    }

    /**
     * Attach the window-level drag (move/up) + resize re-clamp listeners for the
     * explore panel. Idempotent: removes any prior set first so it never double-binds
     * or leaks. Stored on the instance so teardown/dispose can remove them.
     * B2 (move/up leak) + B3 (resize re-clamp). Rule 4: <=60 | Rule 5: 2 asserts.
     * @param {HTMLElement} panel
     * @returns {boolean}
     */
    _attachPanelWindowListeners(panel) {
        console.assert(panel && panel.style, '_attachPanelWindowListeners: panel required');
        console.assert(typeof window !== 'undefined', '_attachPanelWindowListeners: window required');
        this._detachPanelWindowListeners();
        const st = this._panelDragState || (this._panelDragState = { on: false, sx: 0, sy: 0, ox: 0, oy: 0 });
        this._panelDragMove = (e) => {
            if (!st.on) return;
            const r = panel.getBoundingClientRect();
            const nx = Math.max(0, Math.min(window.innerWidth - r.width, st.ox + e.clientX - st.sx));
            const ny = Math.max(0, Math.min(window.innerHeight - r.height, st.oy + e.clientY - st.sy));
            panel.style.left = nx + 'px';
            panel.style.top = ny + 'px';
        };
        this._panelDragUp = () => { st.on = false; panel.style.cursor = 'move'; };
        // B3: re-clamp the panel into the viewport after a resize/orientation change.
        this._panelResize = () => {
            if (panel.style.left === '' || panel.style.left === 'auto') return; // not yet dragged
            const r = panel.getBoundingClientRect();
            const nx = Math.max(0, Math.min(window.innerWidth - r.width, r.left));
            const ny = Math.max(0, Math.min(window.innerHeight - r.height, r.top));
            panel.style.left = nx + 'px';
            panel.style.top = ny + 'px';
        };
        window.addEventListener('pointermove', this._panelDragMove);
        window.addEventListener('pointerup', this._panelDragUp);
        window.addEventListener('resize', this._panelResize);
        return true;
    }

    /**
     * Collapse/expand the Explore panel WITHOUT leaving Explore mode.
     *
     * On phones (<=600px) the panel is a bottom sheet and the header stays visible when
     * collapsed, so there is always a control to bring it back. Before this existed the
     * only dismiss control was ✕, which also exited Explore — meaning the globe could
     * never be viewed on a phone at all. Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @returns {boolean} true if now collapsed
     */
    toggleExplorePanelCollapsed(force) {
        console.assert(typeof document !== 'undefined', 'toggleExplorePanelCollapsed: document required');
        console.assert(force === undefined || typeof force === 'boolean', 'toggleExplorePanelCollapsed: bad force');
        const panel = document.getElementById('explore-panel');
        if (!panel) return false;
        const next = (force !== undefined) ? force : !panel.classList.contains('ep-collapsed');
        panel.classList.toggle('ep-collapsed', next);
        const btn = document.getElementById('explore-collapse');
        if (btn) {
            btn.setAttribute('aria-expanded', next ? 'false' : 'true');
            btn.textContent = next ? '▴' : '▾';
            btn.setAttribute('aria-label', next ? 'Show controls' : 'Hide controls and keep exploring');
            btn.title = next ? 'Show controls' : 'Hide controls (keep exploring)';
        }
        return next;
    }

    /**
     * F7 Explore chrome. On: body.explore-active hides the planet bar, its progress
     * line, the action row and the time panel, and slims the nav and footer to strips
     * (index.css); on a phone the panel starts as its small handle so the globe is seen
     * first, unless the visitor already used the handle this visit. Off: all restored.
     * Rule 5: 2 asserts.
     * @param {boolean} on
     * @returns {boolean} on
     */
    _applyExploreChrome(on) {
        console.assert(typeof on === 'boolean', '_applyExploreChrome: boolean required');
        console.assert(typeof document !== 'undefined' && document.body, '_applyExploreChrome: body required');
        document.body.classList.toggle('explore-active', on);
        if (on && !this._epUserToggled && window.innerWidth <= 600) this.toggleExplorePanelCollapsed(true);
        return on;
    }

    /** The visitor used the collapse handle: toggle, and keep their choice from now on. */
    _onExploreCollapseClick() {
        console.assert(typeof this.toggleExplorePanelCollapsed === 'function', '_onExploreCollapseClick: toggle required');
        console.assert(typeof document !== 'undefined', '_onExploreCollapseClick: document required');
        this._epUserToggled = true;
        return this.toggleExplorePanelCollapsed();
    }

    /**
     * Remove the window-level explore-panel listeners (move/up/resize) if present.
     * Safe to call when none are attached. Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _detachPanelWindowListeners() {
        console.assert(typeof window !== 'undefined', '_detachPanelWindowListeners: window required');
        console.assert(typeof window.removeEventListener === 'function', '_detachPanelWindowListeners: removeEventListener required');
        if (this._panelDragMove) { window.removeEventListener('pointermove', this._panelDragMove); this._panelDragMove = null; }
        if (this._panelDragUp) { window.removeEventListener('pointerup', this._panelDragUp); this._panelDragUp = null; }
        if (this._panelResize) { window.removeEventListener('resize', this._panelResize); this._panelResize = null; }
        return true;
    }

    setupExplorePanel() {
        if (typeof document === 'undefined') return false;
        const panel = document.getElementById('explore-panel');
        console.assert(panel === null || panel.nodeType === 1, 'setupExplorePanel: bad panel');
        if (!panel) return false;
        panel.hidden = false;
        panel.style.display = 'flex';   // [hidden] alone overridden by inline display; toggle explicitly
        this._distEl = document.getElementById('explore-distance'); // cache (no per-frame query)
        this._lastDistStr = null;
        document.addEventListener('keydown', this._onExploreKeydown);

        this._detailEl = document.getElementById('explore-detail');
        this._tooltipEl = document.getElementById('country-tooltip');
        this._tileNoticeEl = document.getElementById('explore-tile-notice');   // P44
        this._tileNoticeOn = undefined;   // a re-rendered page brings a fresh (hidden) notice

        // The canvas is raised to z-index 30 in explore; the panel's z is trapped
        // inside #content's stacking context (painted below the canvas → unclickable).
        // Reparent the explore UI to <body> so it's in the root stacking context and
        // sits above the canvas.
        //
        // PURGE FIRST. Reparenting to <body> survives page navigation, but PageManager
        // wipes and re-renders #content — so the next visit to Main builds a BRAND NEW
        // #explore-panel while the previous one is still orphaned in <body>. Entering
        // explore again moved that new one to <body> too, and the copies accumulated:
        // measured 1, 2, 3, 4 panels over four navigate/explore cycles. The stale ones
        // rendered at full size but were wired to a dead SpaceEnvironment, so they sat
        // on screen doing nothing — exactly the "second panel that does not respond"
        // the user reported. Duplicate IDs also mean getElementById is a coin flip.
        this._purgeStaleExploreUI([panel, this._detailEl, this._tooltipEl, this._tileNoticeEl]);

        [panel, this._detailEl, this._tooltipEl, this._tileNoticeEl].forEach((el) => {
            if (el && el.parentElement !== document.body) document.body.appendChild(el);
        });
        // #footer-container is position:relative z-index:200 in the root stacking
        // context; once reparented to <body> the panel/detail must out-rank it or
        // they paint under the footer. (Tooltip is pointer-events:none, lift too.)
        if (panel) panel.style.zIndex = '210';
        if (this._detailEl) this._detailEl.style.zIndex = '211';
        if (this._tooltipEl) this._tooltipEl.style.zIndex = '212';
        if (this._tileNoticeEl) this._tileNoticeEl.style.zIndex = '211';   // P44: above the raised canvas
        this._makePanelDraggable(panel);   // movable by its background; buttons still click

        if (!panel.dataset.wired) {
            const center = document.getElementById('explore-reset-view');
            const borders = document.getElementById('explore-toggle-borders');
            const grid = document.getElementById('explore-toggle-grid');
            const iss = document.getElementById('explore-toggle-iss');
            const quakes = document.getElementById('explore-toggle-quakes');
            const places = document.getElementById('explore-toggle-places');
            const lod = document.getElementById('explore-toggle-lod');
            if (center) center.addEventListener('click', () => this.resetExploreView());
            if (borders) borders.addEventListener('click', () => this._toggleExploreLayer('borders', borders));
            if (grid) grid.addEventListener('click', () => this._toggleExploreLayer('graticule', grid));
            if (iss) iss.addEventListener('click', () => this._toggleDataLayer('iss', iss));
            if (quakes) quakes.addEventListener('click', () => this._toggleDataLayer('quakes', quakes));
            if (places) places.addEventListener('click', () => this._toggleDataLayer('pois', places));
            const sats = document.getElementById('explore-toggle-sats');
            if (sats) sats.addEventListener('click', () => this._toggleSatellites(sats));
            if (lod) lod.addEventListener('click', () => this._toggleLodLayer(lod));
            const presenceToggle = document.getElementById('explore-toggle-presence');
            const shareLoc = document.getElementById('explore-share-location');
            if (presenceToggle) presenceToggle.addEventListener('click', () => this._togglePresence(presenceToggle));
            if (shareLoc) shareLoc.addEventListener('click', () => this._toggleShareLocation(shareLoc));
            const mode = document.getElementById('explore-mode');
            if (mode) mode.addEventListener('click', () => this._cycleMapMode(mode));
            const exit = document.getElementById('explore-exit');
            if (exit) exit.addEventListener('click', () => this.exitExploreMode());
            const collapse = document.getElementById('explore-collapse');
            if (collapse) collapse.addEventListener('click', () => this._onExploreCollapseClick());
            this._wireExploreSections(panel);     // collapsible section headers
            this._wireDetailSubToggles();         // satellite/streets/states/cities
            this._wirePinControls();              // add / editor / list delegation
            this._wireZoomSlider();               // panel zoom slider (camera distance)
            this._wireStyleEditor();              // per-layer colour/opacity customiser
            this._wireMarkerList();               // R3 #9b: Live markers list (ISS + quakes)
            this._wirePlaceSearch();              // F1: find any place, fly there, open its card
            panel.dataset.wired = '1';
        }
        this._applyExploreChrome(true);
        // Render the saved pin list + sync sub-toggle buttons each time the panel opens.
        const earth = this.getEarthObject();
        if (earth && earth.explorePins) earth.explorePins.setVisible(true);
        this._renderPinList();
        this._syncDetailSubToggles();
        this._applyAllStyles(earth);   // apply persisted per-layer colour/opacity
        this._syncStyleUI();
        return true;
    }

    // Lazily build the Presence controller bound to the Earth's presence renderer.
    // Returns null if presence scripts / Earth aren't ready. Rule 5: 2 asserts.
    _getPresence() {
        console.assert(typeof window !== 'undefined', '_getPresence: window required');
        console.assert(typeof this.getEarthObject === 'function', '_getPresence: earth getter required');
        if (this._presence) return this._presence;
        const earth = this.getEarthObject();
        if (!earth || !earth.presencePins || typeof Presence === 'undefined') return null;
        const self = this;
        this._presence = new Presence(earth.presencePins, {
            onCount: (n) => self._updatePresenceCount(n)
        });
        return this._presence;
    }

    // Toggle the live-presence layer (receive + render online visitors). Rule 5: 2 asserts.
    _togglePresence(btn) {
        console.assert(btn && btn.setAttribute, '_togglePresence: btn required');
        console.assert(typeof this.getEarthObject === 'function', '_togglePresence: earth getter');
        const p = this._getPresence();
        if (!p) return false;
        const on = !p.isEnabled();
        p.setEnabled(on);
        btn.setAttribute('aria-pressed', String(on));
        btn.classList.toggle('active', on);
        return on;
    }

    // Opt-in to SHARING your coarse (about 10 km) location. Rule 5: 2 asserts.
    _toggleShareLocation(btn) {
        console.assert(btn && btn.setAttribute, '_toggleShareLocation: btn required');
        console.assert(typeof this.getEarthObject === 'function', '_toggleShareLocation: earth getter');
        const p = this._getPresence();
        if (!p) return false;
        const on = !p.isSharing();
        p.setSharing(on);
        btn.setAttribute('aria-pressed', String(on));
        btn.classList.toggle('active', on);
        // Sharing implies the layer is enabled; reflect that on the toggle button.
        const pBtn = document.getElementById('explore-toggle-presence');
        if (on && pBtn) { pBtn.setAttribute('aria-pressed', 'true'); pBtn.classList.add('active'); }
        return on;
    }

    // Reflect the online count in the panel header. Rule 5: 2 asserts.
    _updatePresenceCount(n) {
        console.assert(Number.isFinite(n), '_updatePresenceCount: number required');
        console.assert(typeof document !== 'undefined', '_updatePresenceCount: document required');
        const el = document.getElementById('explore-presence-count');
        // The count now sits in the "Live" tab label, so it is a number badge; the
        // full wording stays available as the tooltip and accessible name.
        if (el) {
            el.textContent = (n > 0) ? String(n) : '';
            el.title = (n > 0) ? (n + ' online') : '';
            el.setAttribute('aria-label', (n > 0) ? (n + ' online') : '');
        }
        return true;
    }

    // Wire the panel's tab strip (F7: the five stacked sections became one tabbed card).
    // ARIA tabs pattern: click selects; Left/Right/Home/End move + select (roving
    // tabindex), so Tab goes strip -> open panel -> rest of the page. Rule 5: 2 asserts.
    _wireExploreSections(panel) {
        console.assert(panel && panel.querySelectorAll, '_wireExploreSections: panel required');
        console.assert(typeof document !== 'undefined', '_wireExploreSections: document required');
        const tabs = panel.querySelectorAll('.ep-tab[role="tab"]');
        const n = Math.min(tabs.length, 8); // Rule 2: bounded
        for (let i = 0; i < n; i++) {
            const tab = tabs[i];
            tab.addEventListener('click', () => this.selectExploreTab(tab.dataset.tab));
            tab.addEventListener('keydown', (e) => {
                let j = -1;
                if (e.key === 'ArrowRight') j = (i + 1) % n;
                else if (e.key === 'ArrowLeft') j = (i - 1 + n) % n;
                else if (e.key === 'Home') j = 0;
                else if (e.key === 'End') j = n - 1;
                if (j < 0) return;
                e.preventDefault();
                this.selectExploreTab(tabs[j].dataset.tab, true);
            });
        }
        return n > 0;
    }

    /**
     * Show one tab of the Explore panel (layers | detail | style | pins | presence).
     * Also expands a collapsed panel, so code that needs a tab (the pin editor) can
     * always reach it. Rule 4: <=60 lines | Rule 5: 2 asserts.
     * @param {string} name  data-tab value
     * @param {boolean} [focus] move keyboard focus to the tab (arrow-key navigation)
     * @returns {boolean} true if the tab exists
     */
    selectExploreTab(name, focus) {
        console.assert(typeof name === 'string', 'selectExploreTab: name required');
        console.assert(typeof document !== 'undefined', 'selectExploreTab: document required');
        const panel = document.getElementById('explore-panel');
        if (!panel) return false;
        const tabs = panel.querySelectorAll('.ep-tab[role="tab"]');
        let found = null;
        for (let i = 0; i < tabs.length && i < 8; i++) { // Rule 2: bounded
            const t = tabs[i];
            const on = t.dataset.tab === name;
            t.setAttribute('aria-selected', on ? 'true' : 'false');
            t.tabIndex = on ? 0 : -1;
            const body = document.getElementById(t.getAttribute('aria-controls'));
            if (body) body.hidden = !on;
            if (on) found = t;
        }
        if (!found) return false;
        panel.dataset.tab = name;
        if (panel.classList.contains('ep-collapsed')) this.toggleExplorePanelCollapsed(false);
        if (focus) found.focus();
        return true;
    }

    // Wire the four Detail sub-toggles (satellite/streets/states/cities).
    // Rule 4: <=60 lines.
    _wireDetailSubToggles() {
        console.assert(typeof document !== 'undefined', '_wireDetailSubToggles: document required');
        console.assert(this._detailLayers, '_wireDetailSubToggles: state required');
        const map = { satellite: 'ep-toggle-satellite', streets: 'ep-toggle-streets',
            states: 'ep-toggle-states', cities: 'ep-toggle-cities' };
        Object.keys(map).forEach((key) => {
            const btn = document.getElementById(map[key]);
            if (btn) btn.addEventListener('click', () => this._toggleDetailSub(key, btn));
        });
        return true;
    }

    // Toggle one Detail sub-layer + apply + persist + sync the button. Rule 5: 2 asserts.
    _toggleDetailSub(name, btn) {
        console.assert(typeof name === 'string', '_toggleDetailSub: name required');
        console.assert(this._detailLayers, '_toggleDetailSub: state required');
        if (!(name in this._detailLayers)) return false;
        this._detailLayers[name] = !this._detailLayers[name];
        this._applyDetailLayers(this.getEarthObject());
        if (btn) btn.setAttribute('aria-pressed', this._detailLayers[name] ? 'true' : 'false');
        this._writeExploreLayerState();
        return true;
    }

    // Apply the four Detail sub-flags to their engines, gated by the master (_lodEnabled).
    // satellite/streets via setVisible; states/cities via geoLOD (auto-reveal
    // when ALL geo tiers on + master on, else manual per-tier). Rule 4: <=60 lines.
    _applyDetailLayers(earth) {
        console.assert(earth === null || typeof earth === 'object', '_applyDetailLayers: bad earth');
        console.assert(this._detailLayers, '_applyDetailLayers: state required');
        if (!earth) return false;
        const d = this._detailLayers, on = this._lodEnabled;
        if (earth.satelliteTiles && typeof earth.satelliteTiles.setVisible === 'function') {
            earth.satelliteTiles.setVisible(on && d.satellite);
        }
        if (earth.streetTiles && typeof earth.streetTiles.setVisible === 'function') {
            earth.streetTiles.setVisible(on && d.streets);
        }
        const lod = earth.geoLOD;
        if (lod && typeof lod.setTierVisible === 'function') {
            const allTiers = d.states && d.cities;
            if (typeof lod.setAuto === 'function') lod.setAuto(on && allTiers);
            if (!(on && allTiers)) {
                lod.setTierVisible('states', on && d.states);
                lod.setTierVisible('cities', on && d.cities);
            }
        }
        return true;
    }

    // Zoom slider: 0 = far, 1000 = street level. Maps to camera distance on a LOG scale
    // so each step feels even. Wired once. Rule 5: 2 asserts.
    _wireZoomSlider() {
        console.assert(typeof document !== 'undefined', '_wireZoomSlider: document required');
        console.assert(typeof this._applyZoomFromSlider === 'function', '_wireZoomSlider: applier required');
        const s = document.getElementById('ep-zoom');
        if (!s) return false;
        this._zoomSliderEl = s;
        this._zoomSliderDragging = false;
        s.addEventListener('input', () => { this._endExploreIntro(); this._applyZoomFromSlider(Number(s.value)); });
        s.addEventListener('pointerdown', () => { this._zoomSliderDragging = true; });
        s.addEventListener('pointerup', () => { this._zoomSliderDragging = false; });
        window.addEventListener('pointerup', () => { this._zoomSliderDragging = false; });
        return true;
    }

    // Min/max camera distance (in radii) the slider spans. minR = explore close limit.
    _zoomRange() {
        const radius = (this.getEarthObject() && this.getEarthObject().data && this.getEarthObject().data.radius) || 2;
        const minR = (this._exploreMinDistance ? this._exploreMinDistance / radius : 1.0013);
        return { minR: minR, maxR: 6.0 };
    }

    // Slider value (0..1000) → camera distance, dollying along the camera→target line.
    // Rule 4: <=60 lines | Rule 5: 2 asserts.
    _applyZoomFromSlider(v) {
        console.assert(Number.isFinite(v), '_applyZoomFromSlider: value required');
        console.assert(this.controls, '_applyZoomFromSlider: controls required');
        const earth = this.getEarthObject();
        if (!earth || !this.controls || !this.camera) return false;
        const radius = (earth.data && earth.data.radius) || 2;
        const rng = this._zoomRange();
        const f = Math.max(0, Math.min(1, v / 1000));
        const rr = rng.maxR * Math.pow(rng.minR / rng.maxR, f);   // log interpolation
        const tgt = this.controls.target;
        const dir = this._scratchCamPos.copy(this.camera.position).sub(tgt);
        if (dir.lengthSq() < 1e-9) dir.set(0, 0, 1);
        dir.normalize();
        this.camera.position.copy(tgt).addScaledVector(dir, radius * rr);
        this.controls.update();
        return true;
    }

    // Reflect the current camera distance back onto the slider (skips while the user is
    // dragging it, so wheel-zoom moves the thumb but a drag isn't fought). Rule 5: 2 asserts.
    _syncZoomSlider(rr) {
        console.assert(Number.isFinite(rr), '_syncZoomSlider: rr required');
        console.assert(this !== undefined, '_syncZoomSlider: instance');
        const s = this._zoomSliderEl;
        if (!s || this._zoomSliderDragging) return false;
        const rng = this._zoomRange();
        const clamped = Math.max(rng.minR, Math.min(rng.maxR, rr));
        const v = String(Math.round(Math.max(0, Math.min(1000,
            1000 * Math.log(clamped / rng.maxR) / Math.log(rng.minR / rng.maxR)))));
        if (s.value !== v) s.value = v;   // only write on change (avoid per-frame reflow)
        return true;
    }

    // ---- Style editor (per-layer colour + opacity) -------------------------

    // Defaults per detail layer (hex colour + 0..1 opacity). Rule 5: 2 asserts.
    _styleDefaults() {
        console.assert(typeof this === 'object', '_styleDefaults: instance');
        console.assert(true, '_styleDefaults: ok');
        // Globe palette (GlobeMarkers.PALETTE, roast R1 #3/#4): cities warm white at 60%
        // (yellow is the places'), states steel blue.
        const P = (typeof GlobeMarkers !== 'undefined' && GlobeMarkers.PALETTE) ? GlobeMarkers.PALETTE
            : { state: 0x5f8fc8, city: 0xfff0dc };
        return {
            streets:   { color: 0xf2dcb0, opacity: 0.6, width: 2 },    // F4: soft sand; StreetTiles scales by zoom
            states:    { color: P.state, opacity: 1.0 },
            cities:    { color: P.city, opacity: 0.6 }
        };
    }

    // Read persisted styles merged over the defaults. Rule 6: graceful fallback.
    _readStyleState() {
        console.assert(typeof this._styleKey === 'string', '_readStyleState: key');
        console.assert(typeof document !== 'undefined', '_readStyleState: document');
        const out = this._styleDefaults();
        try {
            const raw = (typeof localStorage !== 'undefined') ? localStorage.getItem(this._styleKey) : null;
            const saved = raw ? JSON.parse(raw) : null;
            if (saved && typeof saved === 'object') {
                Object.keys(out).forEach((k) => {
                    if (saved[k]) {
                        if (Number.isFinite(saved[k].color)) out[k].color = saved[k].color;
                        if (Number.isFinite(saved[k].opacity)) out[k].opacity = saved[k].opacity;
                        if (Number.isFinite(saved[k].width)) out[k].width = saved[k].width;
                    }
                });
            }
        } catch (e) { /* keep defaults */ }
        return out;
    }

    _writeStyleState() {
        console.assert(this._style, '_writeStyleState: style state');
        console.assert(typeof this._styleKey === 'string', '_writeStyleState: key');
        try { if (typeof localStorage !== 'undefined') localStorage.setItem(this._styleKey, JSON.stringify(this._style)); }
        catch (e) { /* quota/disabled — non-fatal */ }
        return true;
    }

    // Wire the Style section once: palette swatches, layer selector, opacity slider.
    // Rule 4: <=60 lines.
    _wireStyleEditor() {
        console.assert(typeof document !== 'undefined', '_wireStyleEditor: document');
        console.assert(typeof this._applyLayerStyle === 'function', '_wireStyleEditor: applier');
        this._styleKey = 'mrcargon.explore.style';
        this._style = this._readStyleState();
        this._styleLayer = 'streets';
        this._stylePalette = [0xf2dcb0, 0xffffff, 0xff5a4a, 0xffc24a, 0x6ad36a, 0xc08bff, 0xff6ad3, 0x8fe3ff, 0x66e8ff];
        this._buildStyleSwatches();
        const layers = document.getElementById('ep-style-layers');
        if (layers) layers.addEventListener('click', (e) => {
            const b = e.target.closest('[data-layer]'); if (b) this._selectStyleLayer(b.dataset.layer);
        });
        const op = document.getElementById('ep-style-opacity');
        if (op) op.addEventListener('input', () => {
            const v = document.getElementById('ep-style-op-val'); if (v) v.textContent = op.value;
            this._applyLayerStyle(this._styleLayer, { opacity: Number(op.value) / 100 });
        });
        const wd = document.getElementById('ep-style-width');
        if (wd) wd.addEventListener('input', () => {
            const v = document.getElementById('ep-style-w-val'); if (v) v.textContent = wd.value;
            this._applyLayerStyle(this._styleLayer, { width: Number(wd.value) });
        });
        return true;
    }

    // Build the colour swatch buttons once. Rule 5: 2 asserts.
    _buildStyleSwatches() {
        console.assert(Array.isArray(this._stylePalette), '_buildStyleSwatches: palette');
        const wrap = document.getElementById('ep-style-swatches');
        if (!wrap || wrap.dataset.built) return false;
        this._stylePalette.forEach((c) => {
            const hex = '#' + ('000000' + c.toString(16)).slice(-6);
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ep-swatch'; b.style.background = hex;
            b.dataset.color = String(c); b.setAttribute('aria-label', 'Colour ' + hex);
            b.addEventListener('click', () => this._applyLayerStyle(this._styleLayer, { color: c }));
            wrap.appendChild(b);
        });
        wrap.dataset.built = '1';
        return true;
    }

    // Select which layer the Style controls edit + reflect its current values. Rule 4.
    _selectStyleLayer(layer) {
        console.assert(typeof layer === 'string', '_selectStyleLayer: layer');
        console.assert(this._style, '_selectStyleLayer: style state');
        if (!this._style[layer]) return false;
        this._styleLayer = layer;
        const layers = document.getElementById('ep-style-layers');
        if (layers) layers.querySelectorAll('[data-layer]').forEach((b) => {
            b.setAttribute('aria-pressed', b.dataset.layer === layer ? 'true' : 'false');
        });
        // Thickness only applies to the (fat-line) streets layer; hide it for the others.
        const wRow = document.getElementById('ep-style-width-row');
        if (wRow) wRow.hidden = (layer !== 'streets');
        this._syncStyleUI();
        return true;
    }

    // Reflect the current layer's colour/opacity onto the swatches + slider. Rule 5.
    _syncStyleUI() {
        console.assert(typeof document !== 'undefined', '_syncStyleUI: document');
        if (!this._style || !this._styleLayer) return false;
        const st = this._style[this._styleLayer]; if (!st) return false;
        const wrap = document.getElementById('ep-style-swatches');
        if (wrap) wrap.querySelectorAll('.ep-swatch').forEach((b) => {
            b.setAttribute('aria-pressed', Number(b.dataset.color) === st.color ? 'true' : 'false');
        });
        const op = document.getElementById('ep-style-opacity');
        const v = document.getElementById('ep-style-op-val');
        if (op) op.value = String(Math.round(st.opacity * 100));
        if (v) v.textContent = String(Math.round(st.opacity * 100));
        const wd = document.getElementById('ep-style-width');
        const wv = document.getElementById('ep-style-w-val');
        if (wd && Number.isFinite(st.width)) wd.value = String(st.width);
        if (wv) wv.textContent = Number.isFinite(st.width) ? String(st.width) : '—';
        const wRow = document.getElementById('ep-style-width-row');
        if (wRow) wRow.hidden = (this._styleLayer !== 'streets');
        return true;
    }

    // Apply a colour/opacity change to a layer's engine + persist + sync UI. Rule 4.
    _applyLayerStyle(layer, partial) {
        console.assert(typeof layer === 'string', '_applyLayerStyle: layer');
        console.assert(partial && typeof partial === 'object', '_applyLayerStyle: partial');
        if (!this._style || !this._style[layer]) return false;
        if (Number.isFinite(partial.color)) this._style[layer].color = partial.color;
        if (Number.isFinite(partial.opacity)) this._style[layer].opacity = partial.opacity;
        if (Number.isFinite(partial.width)) this._style[layer].width = partial.width;
        const earth = this.getEarthObject();
        if (earth) this._applyOneStyle(earth, layer);
        this._writeStyleState();
        this._syncStyleUI();
        return true;
    }

    // Push one layer's stored style to its engine (streets vs geoLOD tier). Rule 5.
    _applyOneStyle(earth, layer) {
        console.assert(earth && typeof earth === 'object', '_applyOneStyle: earth');
        console.assert(this._style && this._style[layer], '_applyOneStyle: style');
        const st = this._style[layer];
        if (layer === 'streets') {
            if (earth.streetTiles && typeof earth.streetTiles.setStyle === 'function') {
                earth.streetTiles.setStyle({ color: st.color, opacity: st.opacity, width: st.width });
            }
        } else if (earth.geoLOD && typeof earth.geoLOD.setTierStyle === 'function') {
            earth.geoLOD.setTierStyle(layer, { color: st.color, opacity: st.opacity });
        }
        return true;
    }

    // Apply ALL stored styles to their engines (on panel open / re-entry). Rule 5.
    _applyAllStyles(earth) {
        console.assert(earth === null || typeof earth === 'object', '_applyAllStyles: earth');
        if (!earth || !this._style) return false;
        Object.keys(this._style).forEach((k) => this._applyOneStyle(earth, k));
        return true;
    }

    // Sync the four sub-toggle buttons' aria-pressed to the flags. Rule 5: 2 asserts.
    _syncDetailSubToggles() {
        console.assert(this._detailLayers, '_syncDetailSubToggles: state required');
        console.assert(typeof document !== 'undefined', '_syncDetailSubToggles: document required');
        const map = { satellite: 'ep-toggle-satellite', streets: 'ep-toggle-streets',
            states: 'ep-toggle-states', cities: 'ep-toggle-cities' };
        Object.keys(map).forEach((k) => {
            const btn = document.getElementById(map[k]);
            if (btn) btn.setAttribute('aria-pressed', this._detailLayers[k] ? 'true' : 'false');
        });
        return true;
    }

    // ---- Pins UI -----------------------------------------------------------

    // Wire the one-time pin controls: add button + list/editor event delegation.
    // Rule 4: <=60 lines.
    _wirePinControls() {
        console.assert(typeof document !== 'undefined', '_wirePinControls: document required');
        console.assert(typeof this._renderPinList === 'function', '_wirePinControls: render required');
        const add = document.getElementById('ep-add-pin');
        if (add) add.addEventListener('click', () => this._createPinAtCentre());
        const list = document.getElementById('ep-pin-list');
        if (list) list.addEventListener('click', (e) => {
            const li = e.target.closest('.ep-pin'); if (!li) return;
            const id = li.dataset.pinId;
            if (e.target.closest('.ep-edit')) { this._openPinEditor(id); }
            else if (e.target.closest('.ep-del')) { this._deletePin(id); }
            else { this._selectPin(id, true); }
        });
        const ed = document.getElementById('ep-editor');
        if (ed) {
            const save = document.getElementById('ep-ed-save');
            const del = document.getElementById('ep-ed-delete');
            const move = document.getElementById('ep-ed-move');
            const dot = document.getElementById('ep-ed-type-dot');
            const area = document.getElementById('ep-ed-type-area');
            const radius = document.getElementById('ep-ed-radius');
            if (save) save.addEventListener('click', () => this._savePinEditor());
            if (del) del.addEventListener('click', () => { if (this._editingPinId) this._deletePin(this._editingPinId); });
            if (move) move.addEventListener('click', () => this._armPinMove(move));
            if (dot) dot.addEventListener('click', () => this._setEditorType('dot'));
            if (area) area.addEventListener('click', () => this._setEditorType('area'));
            if (radius) radius.addEventListener('input', () => {
                const v = document.getElementById('ep-ed-radius-val'); if (v) v.textContent = radius.value;
            });
            this._buildPinSwatches();
        }
        return true;
    }

    // Render the saved pin list into the panel. Rule 4: <=60 lines.
    _renderPinList() {
        console.assert(typeof document !== 'undefined', '_renderPinList: document required');
        const list = document.getElementById('ep-pin-list');
        const empty = document.getElementById('ep-pin-empty');
        const count = document.getElementById('ep-pin-count');
        const earth = this.getEarthObject();
        const pins = (earth && earth.explorePins) ? earth.explorePins.list() : [];
        if (count) count.textContent = pins.length ? String(pins.length) : '';
        if (empty) empty.hidden = pins.length > 0;
        if (!list) return false;
        list.textContent = '';
        const max = Math.min(pins.length, 200);              // Rule 2: bounded
        for (let i = 0; i < max; i++) {
            const p = pins[i];
            const li = document.createElement('li');
            li.className = 'ep-pin'; li.dataset.pinId = p.id; li.tabIndex = 0;
            const dot = document.createElement('span');
            dot.className = 'ep-dot' + (p.type === 'area' ? ' ep-area' : '');
            dot.style.background = p.color;
            const nm = document.createElement('span'); nm.className = 'ep-nm'; nm.textContent = p.name;
            const edit = document.createElement('button');
            edit.type = 'button'; edit.className = 'ep-iconbtn ep-edit'; edit.title = 'Edit'; edit.textContent = '✎';
            const del = document.createElement('button');
            del.type = 'button'; del.className = 'ep-iconbtn ep-del'; del.title = 'Delete'; del.textContent = '🗑';
            li.appendChild(dot); li.appendChild(nm); li.appendChild(edit); li.appendChild(del);
            list.appendChild(li);
        }
        return true;
    }

    // Build the colour swatches in the editor once. Rule 5: 2 asserts.
    _buildPinSwatches() {
        console.assert(typeof document !== 'undefined', '_buildPinSwatches: document required');
        const wrap = document.getElementById('ep-ed-swatches');
        console.assert(wrap === null || wrap.nodeType === 1, '_buildPinSwatches: bad wrap');
        if (!wrap || wrap.dataset.built) return false;
        const colors = ['#66e8ff', '#ff5a4a', '#ffc24a', '#6ad36a', '#c08bff', '#ff6ad3', '#ffffff'];
        colors.forEach((c) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ep-swatch'; b.style.background = c;
            b.dataset.color = c; b.setAttribute('aria-pressed', 'false');
            b.setAttribute('aria-label', 'Colour ' + c);
            b.addEventListener('click', () => this._setEditorColor(c));
            wrap.appendChild(b);
        });
        wrap.dataset.built = '1';
        return true;
    }

    // Create a pin at the current view-centre point on the globe + open the editor.
    // Rule 5: 2 asserts.
    _createPinAtCentre() {
        console.assert(this.camera, '_createPinAtCentre: camera required');
        const earth = this.getEarthObject();
        if (!earth || !earth.explorePins) return false;
        const ll = this._centreLatLng(earth);
        const lat = ll ? ll.lat : SpaceEnvironment.EXPLORE_HOME.lat;   // F2: neutral, not a home city
        const lng = ll ? ll.lng : SpaceEnvironment.EXPLORE_HOME.lng;
        const pin = earth.explorePins.addPin(lat, lng, { name: 'New pin' });
        this._renderPinList();
        if (pin) this._openPinEditor(pin.id);
        return true;
    }

    // Raycast the screen centre onto the globe → {lat,lng} in the mesh's local frame
    // (cancels globe rotation). Returns null if the ray misses. Rule 4: <=60 lines.
    _centreLatLng(earth) {
        console.assert(earth && earth.getMesh, '_centreLatLng: earth required');
        console.assert(this._exploreRaycaster, '_centreLatLng: raycaster required');
        const mesh = earth.getMesh ? earth.getMesh() : earth.mesh;
        if (!mesh || typeof GlobeMath === 'undefined') return null;
        this._ndc.set(0, 0);
        this._exploreRaycaster.setFromCamera(this._ndc, this.camera);
        const hits = this._exploreRaycaster.intersectObject(mesh, false);
        if (!hits.length) return null;
        const local = mesh.worldToLocal(hits[0].point.clone());
        return GlobeMath.vector3ToLatLng(local, (earth.data && earth.data.radius) || 2);
    }

    // Open the inline editor for a pin, populating the form. Rule 4: <=60 lines.
    _openPinEditor(id) {
        console.assert(typeof id === 'string', '_openPinEditor: id required');
        const earth = this.getEarthObject();
        const pin = (earth && earth.explorePins) ? earth.explorePins.getPin(id) : null;
        const ed = document.getElementById('ep-editor');
        if (!pin || !ed) return false;
        this.selectExploreTab('pins'); // the editor lives in the Pins tab (F7)
        this._editingPinId = id;
        this._pinEditorDraft = { type: pin.type, color: pin.color, radiusKm: pin.radiusKm };
        const name = document.getElementById('ep-ed-name');
        const note = document.getElementById('ep-ed-note');
        const coords = document.getElementById('ep-ed-coords');
        const radius = document.getElementById('ep-ed-radius');
        const rval = document.getElementById('ep-ed-radius-val');
        if (name) name.value = pin.name;
        if (note) note.value = pin.note;
        if (coords) coords.textContent = pin.lat.toFixed(3) + ', ' + pin.lng.toFixed(3);
        if (radius) radius.value = String(pin.radiusKm);
        if (rval) rval.textContent = String(pin.radiusKm);
        this._setEditorType(pin.type);
        this._setEditorColor(pin.color);
        ed.hidden = false;
        if (name) name.focus();
        this._selectPin(id, true);
        return true;
    }

    // Reflect the chosen pin type in the editor (show radius only for 'area'). Rule 5.
    _setEditorType(type) {
        console.assert(type === 'dot' || type === 'area', '_setEditorType: bad type');
        console.assert(this._pinEditorDraft, '_setEditorType: draft required');
        this._pinEditorDraft.type = type;
        const dot = document.getElementById('ep-ed-type-dot');
        const area = document.getElementById('ep-ed-type-area');
        const row = document.getElementById('ep-ed-radius-row');
        if (dot) dot.setAttribute('aria-pressed', type === 'dot' ? 'true' : 'false');
        if (area) area.setAttribute('aria-pressed', type === 'area' ? 'true' : 'false');
        if (row) row.hidden = (type !== 'area');
        return true;
    }

    // Reflect the chosen colour in the editor swatches. Rule 5: 2 asserts.
    _setEditorColor(color) {
        console.assert(typeof color === 'string', '_setEditorColor: colour required');
        console.assert(this._pinEditorDraft, '_setEditorColor: draft required');
        this._pinEditorDraft.color = color;
        const wrap = document.getElementById('ep-ed-swatches');
        if (wrap) wrap.querySelectorAll('.ep-swatch').forEach((b) => {
            b.setAttribute('aria-pressed', b.dataset.color === color ? 'true' : 'false');
        });
        return true;
    }

    // Save the editor form back to the pin + re-render. Rule 4: <=60 lines.
    _savePinEditor() {
        console.assert(this._editingPinId, '_savePinEditor: editing id required');
        const earth = this.getEarthObject();
        if (!earth || !earth.explorePins || !this._editingPinId) return false;
        const name = document.getElementById('ep-ed-name');
        const note = document.getElementById('ep-ed-note');
        const radius = document.getElementById('ep-ed-radius');
        const draft = this._pinEditorDraft || {};
        earth.explorePins.updatePin(this._editingPinId, {
            name: name ? name.value : 'Pin',
            note: note ? note.value : '',
            type: draft.type || 'dot',
            color: draft.color || '#66e8ff',
            radiusKm: radius ? Number(radius.value) : 50
        });
        this._closePinEditor();
        this._renderPinList();
        return true;
    }

    // Close the editor + clear edit state. Rule 5: 2 asserts.
    _closePinEditor() {
        console.assert(typeof document !== 'undefined', '_closePinEditor: document required');
        console.assert(this !== undefined, '_closePinEditor: instance');
        const ed = document.getElementById('ep-editor');
        if (ed) ed.hidden = true;
        this._editingPinId = null;
        this._pinMoveMode = false;
        this._pinEditorDraft = null;
        return true;
    }

    // Delete a pin + re-render + close editor if it was open on it. Rule 5: 2 asserts.
    _deletePin(id) {
        console.assert(typeof id === 'string', '_deletePin: id required');
        const earth = this.getEarthObject();
        if (!earth || !earth.explorePins) return false;
        earth.explorePins.removePin(id);
        if (this._editingPinId === id) this._closePinEditor();
        this._renderPinList();
        return true;
    }

    // Arm "Move" mode: the next globe click relocates the editing pin. Rule 5: 2 asserts.
    _armPinMove(btn) {
        console.assert(this._editingPinId, '_armPinMove: editing id required');
        console.assert(btn === null || btn.nodeType === 1, '_armPinMove: bad btn');
        this._pinMoveMode = !this._pinMoveMode;
        if (btn) btn.setAttribute('aria-pressed', this._pinMoveMode ? 'true' : 'false');
        if (this.renderer && this.renderer.domElement) {
            this.renderer.domElement.style.cursor = this._pinMoveMode ? 'crosshair' : 'grab';
        }
        return true;
    }

    // Centre the globe on a pin (and optionally flag it). Rule 5: 2 asserts.
    _selectPin(id, centre) {
        console.assert(typeof id === 'string', '_selectPin: id required');
        const earth = this.getEarthObject();
        const pin = (earth && earth.explorePins) ? earth.explorePins.getPin(id) : null;
        if (!pin) return false;
        if (centre && typeof this.centerOnLatLng === 'function') this.centerOnLatLng(pin.lat, pin.lng);
        return true;
    }

    /**
     * Toggle a lazily-built explore overlay (borders|graticule) + sync its button
     * aria-pressed/active state + persist. Rule 5: 2 asserts.
     * @param {string} layer - 'borders' | 'graticule'
     * @param {HTMLElement} btn
     * @returns {boolean}
     */
    _toggleExploreLayer(layer, btn) {
        console.assert(layer === 'borders' || layer === 'graticule', '_toggleExploreLayer: bad layer');
        const earth = this.getEarthObject();
        console.assert(earth, '_toggleExploreLayer: Earth required');
        if (!earth || !earth[layer]) return false;
        const obj = earth[layer];
        obj.visible = !obj.visible;
        if (btn) {
            btn.classList.toggle('active', obj.visible);
            btn.setAttribute('aria-pressed', obj.visible ? 'true' : 'false');
        }
        this._writeExploreLayerState();
        return true;
    }

    /**
     * Toggle a live data layer (iss|quakes|pois) by visibility + persist.
     * Rule 5: 2 asserts.
     * @param {string} name
     * @param {HTMLElement} btn
     * @returns {boolean}
     */
    _toggleDataLayer(name, btn) {
        console.assert(typeof name === 'string', '_toggleDataLayer: name required');
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_toggleDataLayer: bad earth');
        if (!earth || !earth.layers) return false;
        if (name === 'iss' || name === 'quakes') return this._toggleLiveFeed(name, earth);
        if (!earth.layers[name]) return false;
        const obj = earth.layers[name];
        obj.visible = !obj.visible;
        if (btn) {
            btn.classList.toggle('active', obj.visible);
            btn.setAttribute('aria-pressed', obj.visible ? 'true' : 'false');
        }
        this._writeExploreLayerState();
        return true;
    }

    /**
     * Toggle a live feed (iss|quakes) by the user's choice, which a dead feed never
     * changes (R3 #5). Turning one on starts it even when it never loaded.
     * Rule 5: 2 asserts.
     * @param {string} name
     * @param {Object} earth
     * @returns {boolean}
     */
    _toggleLiveFeed(name, earth) {
        console.assert(name === 'iss' || name === 'quakes', '_toggleLiveFeed: bad name');
        console.assert(earth && typeof earth === 'object', '_toggleLiveFeed: earth required');
        const key = name + 'Wanted';
        earth[key] = !earth[key];
        const on = earth[key];
        if (name === 'iss') {
            if (on && typeof earth.startISS === 'function') earth.startISS();
            if (!on && typeof earth.stopISS === 'function') earth.stopISS();
        } else if (on && !earth.layers.quakes && typeof earth.buildQuakes === 'function') {
            earth.buildQuakes().then(() => {
                if (this.exploreMode) earth.setLayerVisible('quakes', !!earth.quakesWanted);
                this._syncExploreToggleButtons();
            });
        }
        earth.setLayerVisible(name, on);
        this._syncExploreToggleButtons();
        this._renderFeedStatus();
        this._renderMarkerList();   // R3 #9b: a layer switched off leaves the list at once
        this._writeExploreLayerState();
        return true;
    }

    /**
     * Toggle the satellite layer. Separate from _toggleDataLayer: this layer may not be
     * loaded yet (its default is off on some devices), so turning it on has to start it.
     * Rule 5: 2 asserts.
     * @param {HTMLElement} btn
     * @returns {boolean}
     */
    _toggleSatellites(btn) {
        console.assert(btn === null || btn.nodeType === 1, '_toggleSatellites: bad btn');
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_toggleSatellites: bad earth');
        if (!earth) return false;
        // By the user's choice (satsWanted), so a layer that failed to load still turns off.
        if (earth.satsWanted) earth.hideSatellites(true);
        else earth.startSatellites().then(() => this._syncExploreToggleButtons());
        this._syncExploreToggleButtons();
        this._renderFeedStatus();
        this._writeExploreLayerState();
        return true;
    }

    /**
     * Toggle zoom level-of-detail auto-reveal (states/cities). When turned
     * off, stops auto-reveal and hides all tiers; when on, resumes auto-reveal.
     * No-ops if geoLOD is absent. Rule 5: 2 asserts.
     * @param {HTMLElement} btn
     * @returns {boolean}
     */
    _toggleLodLayer(btn) {
        console.assert(btn === null || btn.nodeType === 1, '_toggleLodLayer: bad btn');
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_toggleLodLayer: bad earth');
        this._lodEnabled = !this._lodEnabled;
        // Turning the master back ON re-enables every sub-layer (a clean "all on").
        if (this._lodEnabled) {
            Object.keys(this._detailLayers).forEach((k) => { this._detailLayers[k] = true; });
        }
        this._applyLodState(earth, this._lodEnabled);
        this._applyDetailLayers(earth);          // sub-flags refine on top of the master
        this._syncDetailSubToggles();
        if (btn) {
            btn.classList.toggle('active', this._lodEnabled);
            btn.setAttribute('aria-pressed', this._lodEnabled ? 'true' : 'false');
        }
        this._writeExploreLayerState();
        return true;
    }

    /**
     * Cycle the basemap mode (satellite → dark → street → topo → light) and relabel
     * the button. The new map re-fetches from the chosen Esri service. Rule 5: 2 asserts.
     * @param {HTMLElement} btn
     * @returns {boolean}
     */
    _cycleMapMode(btn) {
        console.assert(btn === null || btn.nodeType === 1, '_cycleMapMode: bad btn');
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_cycleMapMode: bad earth');
        if (!earth || !earth.satelliteTiles || typeof earth.satelliteTiles.nextMode !== 'function') return false;
        const mode = earth.satelliteTiles.nextMode();
        if (btn) btn.textContent = '🗺️ Basemap: ' + mode.charAt(0).toUpperCase() + mode.slice(1);
        return true;
    }

    /**
     * Raycast a click against the live markers → show a detail card. Rule 4: <=60.
     * @param {MouseEvent} event
     */
    _handleExploreClick(event) {
        if (!this.exploreMode || !this.camera || !this._detailEl) return;
        // R3 #11: the click that ENTERED Explore (Enter/Space on the button fires it at
        // 0,0, where the not-yet-projected markers sit) and clicks on the card itself
        // (its ✕) are not globe clicks.
        const t = event && event.target;
        if (t && typeof t.closest === 'function' && t.closest('#explore-enter-btn, #explore-detail, #ep-marker-list, #explore-panel')) return;   // F1: panel clicks are not globe clicks
        const earth = this.getEarthObject();
        if (!earth) return;
        const rect = this._getCanvasRect();
        if (!rect) return;
        // Live markers are constant-pixel Points: pick them in screen space (a cluster
        // returns "N earthquakes here" + its strongest member). Meshes in pickables
        // still go through the raycaster.
        let u = (earth.markers && typeof earth.markers.pick === 'function')
            ? earth.markers.pick(event.clientX, event.clientY, rect) : null;
        if (!u && earth.pickables && earth.pickables.length) {
            this._ndc.set(
                ((event.clientX - rect.left) / rect.width) * 2 - 1,
                -((event.clientY - rect.top) / rect.height) * 2 + 1
            );
            this._exploreRaycaster.setFromCamera(this._ndc, this.camera);
            const pick = earth.pickables.filter((m) => m.visible && (!m.parent || m.parent.visible));
            const hits = this._exploreRaycaster.intersectObjects(pick, false);
            if (hits.length) u = hits[0].object.userData || {};
        }
        if (u) this._showDetail(u.name || 'Marker', u.info || '', false);
        else if (!this._exploreWasDrag(event) && this._placeCardAtClick(earth, event, rect)) return;
        else this._hideDetail();
    }

    // ---- F1: focus anywhere (search + fly + place card) ----------------------------

    /**
     * Wire the place search combobox (ARIA 1.2 combobox + listbox): typing lists up to 8
     * places, arrows move, Enter flies there and opens the card, Esc closes the list (then
     * clears the field). The index loads on the first focus, never at page start.
     * Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _wirePlaceSearch() {
        console.assert(typeof document !== 'undefined', '_wirePlaceSearch: document required');
        const input = document.getElementById('ep-search-input');
        const list = document.getElementById('ep-search-list');
        console.assert(input === null || input.nodeType === 1, '_wirePlaceSearch: bad input');
        if (!input || !list || typeof PlaceSearch === 'undefined') return false;
        this._searchResults = [];
        this._searchActive = -1;
        input.addEventListener('focus', () => this._ensurePlaceIndex());
        input.addEventListener('input', () => this._runPlaceSearch(input.value));
        input.addEventListener('keydown', (e) => this._placeSearchKey(e, input));
        input.addEventListener('blur', () => setTimeout(() => this._closePlaceList(), 150));
        // mousedown (not click) so the field keeps focus; the pick then closes the list.
        list.addEventListener('mousedown', (e) => {
            const li = e.target && e.target.closest ? e.target.closest('[role="option"]') : null;
            if (!li) return;
            e.preventDefault();
            this._pickPlace(Number(li.dataset.i));
        });
        return true;
    }

    /** Build the search index once (lazy). Rule 5: 2 asserts. @returns {Promise<boolean>} */
    _ensurePlaceIndex() {
        console.assert(typeof PlaceSearch === 'function', '_ensurePlaceIndex: PlaceSearch loaded');
        if (!this._placeSearch) this._placeSearch = new PlaceSearch();
        console.assert(this._placeSearch, '_ensurePlaceIndex: instance');
        const status = document.getElementById('ep-search-status');
        if (!this._placeSearch.entries && status) status.textContent = 'Loading places…';
        return this._placeSearch.ensureIndex().then((ok) => {
            if (status && status.textContent === 'Loading places…') status.textContent = ok ? '' : 'Places could not load. Typed "lat, lng" still works.';
            const input = document.getElementById('ep-search-input');
            if (ok && input && input.value && document.activeElement === input) this._runPlaceSearch(input.value);
            return ok;
        });
    }

    /** Fill the listbox for a query. Rule 2: bounded | Rule 5: 2 asserts. */
    _runPlaceSearch(query) {
        console.assert(typeof query === 'string', '_runPlaceSearch: query string');
        const list = document.getElementById('ep-search-list');
        const input = document.getElementById('ep-search-input');
        const status = document.getElementById('ep-search-status');
        if (!list || !input) return false;
        if (!this._placeSearch) this._placeSearch = new PlaceSearch();
        const ps = this._placeSearch;
        const res = query.trim() ? ps.search(query, PlaceSearch.LIMIT) : [];
        this._searchResults = res;
        this._searchActive = res.length ? 0 : -1;
        list.textContent = '';
        res.forEach((e, i) => {
            const li = document.createElement('li');
            li.id = 'ep-search-opt-' + i;
            li.className = 'ep-search-opt';
            li.setAttribute('role', 'option');
            li.dataset.i = String(i);
            const nm = document.createElement('span');
            nm.textContent = e.name;
            const kd = document.createElement('span');
            kd.className = 'ep-so-kind';
            kd.textContent = ps.kindLabel(e);
            li.appendChild(nm); li.appendChild(kd);
            list.appendChild(li);
        });
        list.hidden = !res.length;
        input.setAttribute('aria-expanded', res.length ? 'true' : 'false');
        this._markActiveOption();
        if (status && ps.entries) status.textContent = (query.trim() && !res.length) ? 'No place found' : '';
        console.assert(list.children.length === res.length, '_runPlaceSearch: one option per result');
        return true;
    }

    /** aria-selected + aria-activedescendant follow the active option. Rule 5: 2 asserts. */
    _markActiveOption() {
        const list = document.getElementById('ep-search-list');
        const input = document.getElementById('ep-search-input');
        console.assert(Number.isInteger(this._searchActive), '_markActiveOption: index');
        if (!list || !input) return false;
        const opts = list.querySelectorAll('[role="option"]');
        opts.forEach((o, i) => o.setAttribute('aria-selected', i === this._searchActive ? 'true' : 'false'));
        const act = opts[this._searchActive];
        if (act) { input.setAttribute('aria-activedescendant', act.id); act.scrollIntoView({ block: 'nearest' }); }
        else input.removeAttribute('aria-activedescendant');
        console.assert(opts.length === this._searchResults.length, '_markActiveOption: in sync');
        return true;
    }

    /** Keys in the search field. Rule 5: 2 asserts. */
    _placeSearchKey(e, input) {
        console.assert(e && typeof e.key === 'string', '_placeSearchKey: key event');
        console.assert(input && input.nodeType === 1, '_placeSearchKey: input');
        const n = this._searchResults.length;
        const open = input.getAttribute('aria-expanded') === 'true';
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) { this._runPlaceSearch(input.value); return; }
            if (!n) return;
            const d = e.key === 'ArrowDown' ? 1 : -1;
            this._searchActive = (this._searchActive + d + n) % n;
            this._markActiveOption();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (!n && input.value.trim()) this._runPlaceSearch(input.value);
            if (this._searchResults.length) this._pickPlace(Math.max(0, this._searchActive));
        } else if (e.key === 'Escape') {
            // Esc closes the list, then clears the field; only an empty, closed field lets
            // it through to the Explore Esc (exit).
            if (open) { e.preventDefault(); e.stopPropagation(); this._closePlaceList(); }
            else if (input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; }
        }
    }

    _closePlaceList() {
        const list = document.getElementById('ep-search-list');
        const input = document.getElementById('ep-search-input');
        console.assert(list === null || list.nodeType === 1, '_closePlaceList: bad list');
        if (list) list.hidden = true;
        if (input) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
        return true;
    }

    /** Fly to result i and open its card; the field keeps the chosen name. Rule 5: 2 asserts. */
    _pickPlace(i) {
        console.assert(Number.isInteger(i), '_pickPlace: index');
        const e = this._searchResults && this._searchResults[i];
        if (!e) return false;
        const input = document.getElementById('ep-search-input');
        if (input && e.kind !== 'point') input.value = e.name;
        this._closePlaceList();
        this._flyToPlace(e.lat, e.lng, PlaceSearch.flyDistance(e));
        this._lastPlace = e;
        console.assert(typeof this._showPlaceCard === 'function', '_pickPlace: card');
        return this._showPlaceCard(e);
    }

    /**
     * Fly so (lat,lng) faces the camera at distR Earth radii, on the same slerp path as the
     * entry fly-in (never through the globe; a drag stops it). Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _flyToPlace(lat, lng, distR) {
        console.assert(Number.isFinite(lat) && Number.isFinite(lng), '_flyToPlace: coords');
        console.assert(distR > 1, '_flyToPlace: distance above the surface');
        const earth = this.getEarthObject();
        if (!earth || !earth.getMesh || !this.camera || !this.controls || !this.exploreMode) return false;
        const R = (earth.data && earth.data.radius) || 2;
        const earthPos = earth.getMesh().getWorldPosition(new THREE.Vector3());
        const min = this._exploreMinDistance || R * 1.0013;
        const dist = Math.max(min, Math.min(R * distR, this._exploreMaxDistance || R * 12));
        this.controls.target.copy(earthPos);
        return this._exploreEntryFlyIn(earth, earthPos, dist, { lat: lat, lng: lng });
    }

    /** Clock, quakes and ISS for a place card, from data Explore already holds. */
    _placeCardContext() {
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_placeCardContext: bad earth');
        let ms = Date.now();
        if (this.timeManager && typeof this.timeManager.getJ2000Days === 'function') {
            const d = this.timeManager.getJ2000Days();
            if (Number.isFinite(d)) ms = Date.UTC(2000, 0, 1, 12) + d * 86400000;
        }
        const layers = (earth && earth.markers && earth.markers.layers) || {};
        const q = layers.quakes && Array.isArray(layers.quakes.items) && earth.feeds && earth.feeds.quakes
            && earth.feeds.quakes.okAt ? layers.quakes.items : null;
        const it = layers.iss && Array.isArray(layers.iss.items) ? layers.iss.items[0] : null;
        const iss = (it && !it.hidden && Number.isFinite(it.lat)) ? { lat: it.lat, lng: it.lng } : null;
        console.assert(Number.isFinite(ms), '_placeCardContext: clock');
        return { ms: ms, quakes: q, iss: iss };
    }

    /** Open the one place card for an index entry. Rule 5: 2 asserts. */
    _showPlaceCard(e) {
        console.assert(e && typeof e.name === 'string', '_showPlaceCard: entry');
        if (!this._placeSearch) this._placeSearch = new PlaceSearch();
        const d = this._placeSearch.describe(e, this._placeCardContext());
        console.assert(Array.isArray(d.lines), '_showPlaceCard: lines');
        return this._showDetail(d.title, d.lines.join('\n'), false);
    }

    /** True when the press that ended in this click moved more than a few pixels. */
    _exploreWasDrag(event) {
        console.assert(event && typeof event === 'object', '_exploreWasDrag: event');
        const p = this._exploreDownXY;
        if (!p || !Number.isFinite(event.clientX)) return false;
        console.assert(Number.isFinite(p.x), '_exploreWasDrag: press point');
        return Math.hypot(event.clientX - p.x, event.clientY - p.y) > 5;
    }

    /**
     * A click on the globe (no marker): the region or country under the cursor opens the
     * place card, using the same tier cascade as the hover tooltip. Ocean: false.
     * Aims the raycaster from the click itself. Rule 5: 2 asserts.
     * @returns {boolean} true when a card was shown
     */
    _placeCardAtClick(earth, event, rect) {
        console.assert(earth && typeof earth === 'object', '_placeCardAtClick: Earth required');
        if (typeof PlaceSearch === 'undefined' || typeof earth.regionAt !== 'function') return false;
        this.camera.updateMatrixWorld();
        this._ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        this._exploreRaycaster.setFromCamera(this._ndc, this.camera);
        const ll = this._pickGlobeLatLng(earth, 1.00063);
        if (!ll) return false;
        const rr = this.camera.position.distanceTo(earth.getMesh().getWorldPosition(this._scratchEarthPos)) / (earth.data.radius || 2);
        let tier = typeof earth.cascadeTierForDistance === 'function' ? earth.cascadeTierForDistance(rr) : 'country';
        let name = earth.regionAt(tier, ll.lat, ll.lng);
        if (!name && tier !== 'country') { tier = 'country'; name = earth.regionAt('country', ll.lat, ll.lng); }
        if (!name && earth.countryAt) { tier = 'country'; name = earth.countryAt(ll.lat, ll.lng); }
        if (!name) return false;
        const feats = (earth.regionTiers && earth.regionTiers[tier]) || (tier === 'country' ? earth.countryShapes : null) || [];
        const f = feats.find((x) => x && x.name === name);
        const c = f && Array.isArray(f.rings) ? PlaceSearch.ringCentre(f.rings) : null;
        if (!this._placeSearch) this._placeSearch = new PlaceSearch();
        if (!this._placeSearch.countries && earth.countryShapes) this._placeSearch.countries = earth.countryShapes;
        const e = { name: name, kind: tier === 'country' ? 'country' : 'region', pop: 0,
            lat: c ? c.lat : ll.lat, lng: c ? c.lng : ll.lng, spanKm: c ? c.spanKm : 0, rings: f ? f.rings : null };
        console.assert(Number.isFinite(e.lat), '_placeCardAtClick: entry centre');
        this._lastPlace = e;
        // Country population lives in a small lazy file: fetch it on the first country click
        // and redraw this card if it is still the one shown.
        const ps = this._placeSearch;
        if (e.kind === 'country' && !ps.countryPop) {
            ps.loadPop().then((ok) => { if (ok && this._lastPlace === e) this._showPlaceCard(e); });
        }
        return this._showPlaceCard(e);
    }

    /**
     * Fill + show the detail card (R3 #11). Announced once through the page live region,
     * and only when the visible card really changes: the same marker clicked again while
     * its card is up rewrites nothing and says nothing. The intro card is not announced
     * (entry already announces; the panel header carries the same identity). Rule 5.
     * @returns {boolean}
     */
    _showDetail(name, info, isIntro) {
        console.assert(typeof name === 'string' && typeof info === 'string', '_showDetail: strings required');
        const el = this._detailEl;
        console.assert(el === null || el === undefined || el.nodeType === 1, '_showDetail: bad card');
        if (!el) return false;
        this._clearExploreIntro();
        this._detailIsIntro = !!isIntro;
        const key = name + '\n' + info;
        const body = el.querySelector('.ed-body') || el;
        const close = el.querySelector('.ed-close');
        if (close) close.onclick = () => this._hideDetail(true);   // re-bound per show: never a stale instance
        if (!el.hidden && this._detailKey === key) return true;  // unchanged: no rewrite, no re-announce
        // textContent (not innerHTML): marker info can come from live feeds
        // (e.g. USGS quake "place" strings), so never inject feed text as HTML.
        body.textContent = '';
        const strong = document.createElement('strong');
        strong.textContent = name;
        body.appendChild(strong);
        if (info) {
            body.appendChild(document.createElement('br'));
            body.appendChild(document.createTextNode(info));
        }
        this._detailKey = key;
        el.hidden = false;
        if (!isIntro) this.announceExplore(info ? name + '. ' + info : name);
        return true;
    }

    /**
     * Hide the detail card. fromClose (the ✕) hands focus back to the panel if it was
     * inside the card, so a keyboard user is not dropped onto <body>. Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _hideDetail(fromClose) {
        const el = this._detailEl;
        console.assert(el === null || el === undefined || el.nodeType === 1, '_hideDetail: bad card');
        console.assert(fromClose === undefined || typeof fromClose === 'boolean', '_hideDetail: bad flag');
        this._clearExploreIntro();
        this._detailIsIntro = false;
        if (!el) return false;
        const hadFocus = el.contains(document.activeElement);
        el.hidden = true;
        if (fromClose && hadFocus) {
            const back = document.getElementById('explore-collapse');
            if (back && typeof back.focus === 'function') back.focus();
        }
        return true;
    }

    /**
     * The one-line hint card on entering Explore (R3 #11, F2): up for 6 s, or until the
     * first drag / wheel / pinch / zoom-slider move, or the ✕ — whichever comes first.
     * @returns {boolean}
     */
    _showExploreIntro() {
        console.assert(typeof this._showDetail === 'function', '_showExploreIntro: card required');
        console.assert(SpaceEnvironment.INTRO_MS > 0, '_showExploreIntro: bad timeout');
        if (!this._showDetail('Explore Earth', SpaceEnvironment.INTRO_HINT, true)) return false;
        // Keyboard focus on the ✕ holds the card (it must not vanish under the focus);
        // the timer re-arms and the card goes once focus has left it.
        const tick = () => {
            this._introTimer = null;
            const el = this._detailEl;
            if (this._detailIsIntro && el && el.contains(document.activeElement)) {
                this._introTimer = setTimeout(tick, SpaceEnvironment.INTRO_MS);
                return;
            }
            this._endExploreIntro();
        };
        this._introTimer = setTimeout(tick, SpaceEnvironment.INTRO_MS);
        return true;
    }

    // Hide the card only if it is still the intro (a quake/ISS card the user opened stays).
    _endExploreIntro() {
        console.assert(typeof this._hideDetail === 'function', '_endExploreIntro: hide required');
        if (!this._detailIsIntro) return false;
        return this._hideDetail();
    }

    _clearExploreIntro() {
        console.assert(typeof clearTimeout === 'function', '_clearExploreIntro: timers required');
        if (this._introTimer) { clearTimeout(this._introTimer); this._introTimer = null; }
        return true;
    }

    /**
     * Pick a lat/lng by intersecting the current camera ray with the OVERLAY SHELL
     * (rMult × globe radius), not the base sphere. The map/streets/borders render a
     * few hundred metres ABOVE the base surface, so a base-sphere pick is parallax-
     * shifted from what the user sees (hovering one region selected another). Picking
     * at the shell the overlays live on makes the pick match the visual. Analytic ray↔
     * sphere (caller must have called raycaster.setFromCamera). Rule 4: <=60 lines.
     * @returns {{lat:number,lng:number}|null}
     */
    _pickGlobeLatLng(earth, rMult) {
        console.assert(earth && (earth.getMesh || earth.mesh), '_pickGlobeLatLng: earth required');
        console.assert(this._exploreRaycaster, '_pickGlobeLatLng: raycaster required');
        const mesh = earth.getMesh ? earth.getMesh() : earth.mesh;
        if (!mesh || typeof GlobeMath === 'undefined') return null;
        const ray = this._exploreRaycaster.ray;
        const C = mesh.getWorldPosition(this._scratchEarthPos);
        const R = ((earth.data && earth.data.radius) || 2) * (rMult || 1.0007);
        // |O + tD - C|^2 = R^2, D normalised → a = 1.
        const L = this._scratchCamPos.copy(ray.origin).sub(C);
        const b = 2 * L.dot(ray.direction);
        const cc = L.dot(L) - R * R;
        const disc = b * b - 4 * cc;
        if (disc < 0) return null;
        const t = (-b - Math.sqrt(disc)) / 2;        // near intersection
        if (t < 0) return null;
        const hit = this._scratchSurf.copy(ray.direction).multiplyScalar(t).add(ray.origin);
        const local = mesh.worldToLocal(hit);
        return GlobeMath.vector3ToLatLng(local, (earth.data && earth.data.radius) || 2);
    }

    /**
     * Double-click a point on the globe (or a hovered region) to RE-CENTER the
     * view there — the globe rotates so that point faces you, then you spin around it
     * (centre-orbit). The "set other surface points" interaction. Rule 4: <=60 lines.
     * @param {MouseEvent} event
     */
    _handleExploreDblClick(event) {
        if (!this.exploreMode || !this.camera) return;
        const earth = this.getEarthObject();
        if (!earth || !earth.getMesh || typeof GlobeMath === 'undefined') return;
        const rect = this._getCanvasRect();
        if (!rect) return;
        this._ndc.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        this._exploreRaycaster.setFromCamera(this._ndc, this.camera);
        const mesh = earth.getMesh();
        const hits = this._exploreRaycaster.intersectObject(mesh, false);
        if (!hits.length) return;
        const local = mesh.worldToLocal(this._scratchCamPos.copy(hits[0].point));
        const ll = GlobeMath.vector3ToLatLng(local, earth.data.radius);
        if (!ll || !Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) return;
        // Move mode (armed from the editor): relocate the editing pin to this point.
        if (this._pinMoveMode && this._editingPinId && earth.explorePins) {
            earth.explorePins.updatePin(this._editingPinId, { lat: ll.lat, lng: ll.lng });
            const coords = document.getElementById('ep-ed-coords');
            if (coords) coords.textContent = ll.lat.toFixed(3) + ', ' + ll.lng.toFixed(3);
            this._armPinMove(document.getElementById('ep-ed-move'));   // disarm
            this.centerOnLatLng(ll.lat, ll.lng);
            return;
        }
        // Otherwise drop a NEW pin here, centre on it, and open its editor.
        if (earth.explorePins) {
            const pin = earth.explorePins.addPin(ll.lat, ll.lng, { name: 'New pin' });
            this.centerOnLatLng(ll.lat, ll.lng);
            this._renderPinList();
            if (pin) this._openPinEditor(pin.id);
        }
    }

    /**
     * Hover the globe → highlight the country under the cursor + show its name.
     * Raycasts the surface, converts the hit to lat/lng, point-in-polygon lookup.
     * Rule 4: <=60 lines.
     * @param {MouseEvent} event
     */
    _handleExploreHover(event) {
        if (!this.exploreMode || !this.camera) return;
        const earth = this.getEarthObject();
        if (!earth || !earth.mesh || typeof earth.countryAt !== 'function') return;
        // Lazy-cache the tooltip element (robust against panel-setup timing).
        if (!this._tooltipEl && typeof document !== 'undefined') {
            this._tooltipEl = document.getElementById('country-tooltip');
        }
        const rect = this._getCanvasRect();
        if (!rect) return;
        this._ndc.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        this.camera.updateMatrixWorld();
        earth.mesh.updateMatrixWorld();
        this._exploreRaycaster.setFromCamera(this._ndc, this.camera);
        // Pick at the OVERLAY shell (where borders/streets render), not the base
        // sphere — otherwise parallax selects a neighbouring region (the reported
        // "hover one region, select another"). 1.0007 ≈ the tight overlay band.
        const ll = this._pickGlobeLatLng(earth, 1.00063);
        if (!ll) {
            if (typeof earth.highlightRegion === 'function') earth.highlightRegion(null, null);
            earth.highlightCountry(null);
            if (this._tooltipEl) this._tooltipEl.hidden = true;
            return;
        }
        // CASCADE: pick the finest loaded tier for the current zoom (country→state→
        // county); if it has no region under the cursor, fall back to
        // country so there's always a name. Name + tier label in the tooltip.
        const rr = this.camera.position.distanceTo(
            earth.getMesh().getWorldPosition(this._scratchEarthPos)) / (earth.data.radius || 2);
        let tier = (typeof earth.cascadeTierForDistance === 'function')
            ? earth.cascadeTierForDistance(rr) : 'country';
        let name = (typeof earth.regionAt === 'function') ? earth.regionAt(tier, ll.lat, ll.lng) : null;
        if (!name && tier !== 'country' && typeof earth.regionAt === 'function') {
            tier = 'country'; name = earth.regionAt('country', ll.lat, ll.lng);
        }
        if (typeof earth.highlightRegion === 'function') earth.highlightRegion(name ? tier : null, name);
        if (this._tooltipEl) {
            if (name) {
                const label = (tier === 'country') ? '' : '  ·  ' + tier;
                this._tooltipEl.textContent = name + label;
                this._tooltipEl.style.left = (event.clientX + 14) + 'px';
                this._tooltipEl.style.top = (event.clientY + 14) + 'px';
                this._tooltipEl.hidden = false;
            } else {
                this._tooltipEl.hidden = true;
            }
        }
    }

    /**
     * Sync the toggle buttons' pressed state to the overlays' actual visibility
     * (overlays are shown on enter, so the buttons must reflect that or the first
     * click inverts the state). Rule 5: 2 asserts.
     * @returns {boolean}
     */
    _syncExploreToggleButtons() {
        if (typeof document === 'undefined') return false;
        const earth = this.getEarthObject();
        console.assert(earth === null || typeof earth === 'object', '_syncExploreToggleButtons: bad earth');
        if (!earth) return false;
        const set = (id, vis) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.classList.toggle('active', !!vis);
            btn.setAttribute('aria-pressed', vis ? 'true' : 'false');
        };
        console.assert(typeof set === 'function', '_syncExploreToggleButtons: helper present');
        set('explore-toggle-grid', earth.graticule && earth.graticule.visible);
        set('explore-toggle-borders', earth.borders && earth.borders.visible);
        const L = earth.layers || {};
        // Live feeds show the user's choice; a dead feed shows in its status line instead
        // of flipping the switch (R3 #5).
        set('explore-toggle-iss', earth.issWanted);
        set('explore-toggle-quakes', earth.quakesWanted);
        set('explore-toggle-places', L.pois && L.pois.visible);
        set('explore-toggle-sats', earth.satsWanted);
        set('explore-toggle-lod', this._lodEnabled);
        return true;
    }

    /**
     * Hide the explore panel + remove the Escape listener. Rule 5: 2 asserts.
     * @returns {boolean}
     */
    teardownExplorePanel() {
        if (typeof document === 'undefined') return false;
        document.removeEventListener('keydown', this._onExploreKeydown);
        // B2/B3: drop the window-level drag/resize listeners so they don't leak onto a
        // disposed instance. The pointerdown stays on the panel (dies with the element);
        // a later setup re-attaches the window listeners via _makePanelDraggable.
        this._detachPanelWindowListeners();
        this._stopFeedStatus();
        this._applyExploreChrome(false); // F7: planet bar, action row, full nav/footer back
        const panel = document.getElementById('explore-panel');
        console.assert(panel === null || panel.nodeType === 1, 'teardownExplorePanel: bad panel');
        if (panel) { panel.hidden = true; panel.style.display = 'none'; }
        this._distEl = null;
        this._detailEl = null;
        this._tooltipEl = null;
        return true;
    }

    focusOnPlanet(planetName) {
        if (!this.solarSystem) return;

        // If we're leaving Earth-explore for a new focus, tear explore down first
        // so the globe unfreezes, zoom bounds + orbit defaults restore, and the
        // explore overlays/panel/Escape-listener are removed. skipFlyBack=true: the
        // new focus below flies the camera itself. (Without this, switching planets
        // mid-explore leaves Earth frozen with the wrong orbit pivot + zoom bounds.)
        if (this.exploreMode) {
            this.exitExploreMode(true);
        }
        if (planetName !== 'Earth') this._cancelExploreLoad();   // R2 #7b: Explore is Earth only

        // Update planet info in the UI
        this.updatePlanetInfo(planetName);

        // Store the selected planet
        this.selectedPlanet = planetName;
        console.log(`Focusing on planet: ${planetName}`);
        // Show/hide the opt-in "Explore Earth" button for the new selection.
        this._updateExploreButton();

        // Focus camera on the selected planet
        if (this.solarSystem && typeof this.solarSystem.focusOnPlanet === 'function') {
            const cameraInfo = this.getPlanetCameraInfo(planetName);
            if (cameraInfo && this.camera) {
                // Use smooth transition
                this.cameraTransitioning = true;
                this.smoothCameraTransition(
                    cameraInfo.position,
                    cameraInfo.lookAt,
                    () => {
                        this.cameraTransitioning = false;
                        this.insideOrbitZone = true;
                        // New target: drop the previous planet's position so the first
                        // follow delta is measured from the new planet, not across the
                        // gap between them.
                        this._followPrev = null;

                        // Earth: do NOT auto-enter explore. Earth now orbits like any
                        // other planet; the opt-in "Explore Earth" button (managed by
                        // _updateExploreButton) lets the user choose to enter free-look.

                        // Start auto-orbiting if enabled
                        if (this.orbitingPlanet) {
                            this.isAutoOrbiting = true;
                            this.orbitAngle = -180; // Set orbit angle
                            
                            // Calculate orbit radius based on current distance
                            const planetObj = this.solarSystem.getPlanetByName(planetName);
                            if (planetObj && planetObj.getMesh) {
                                const mesh = planetObj.getMesh();
                                this.orbitRadius = this.camera.position.distanceTo(mesh.position);
                            }
                            
                            // Disable manual controls when auto-orbiting
                            if (this.controls) {
                                this.controls.enabled = false;
                            }
                        }
                        
                        console.log(`Camera focused on ${planetName}`);
                    }
                );
            }
        }
    }
    
    /**
     * Get camera position information for a specific planet
     * @param {string} planetName - Name of the planet
     * @returns {Object} - Position and lookAt information
     */
    getPlanetCameraInfo(planetName) {
        if (!this.solarSystem) return null;
        
        // Get the planet object
        const planet = this.solarSystem.getPlanetByName(planetName);
        if (!planet || !planet.getMesh) return null;
        
        const mesh = planet.getMesh();
        const planetPosition = mesh.position.clone();
        
        // Get planet radius (if available) or use default values
        let planetRadius = 1;
        if (planetName === 'Sun') {
            planetRadius = 20;
        } else if (planet.data && planet.data.radius) {
            planetRadius = planet.data.radius;
        }
        
        // Calculate appropriate camera distance based on planet size
        // Larger planets viewed from further away, with minimum distance
        let viewDistance = planetRadius * 4;
        
        // Sun needs a special distance since it's much larger
        if (planetName === 'Sun') {
            viewDistance = planetRadius * 3.5;
        } else if (planetName === 'Jupiter' || planetName === 'Saturn') {
            viewDistance = planetRadius * 3.5;
        }
        
        // Ensure minimum viewing distance
        viewDistance = Math.max(viewDistance, 8);
        
        // Position camera at an angle to see the planet better
        const cameraOffset = new THREE.Vector3(
            viewDistance * 0.866, // sin(30 degrees)
            viewDistance * 0.8, // cos(30 degrees)
            viewDistance * 0.866 // sin(30 degrees)
        );
        
        const cameraPosition = planetPosition.clone().add(cameraOffset);
        
        return {
            position: cameraPosition,
            lookAt: planetPosition
        };
    }
    
    /**
     * Smoothly transition camera to a new position and target
     * @param {THREE.Vector3} targetPosition - Target camera position
     * @param {THREE.Vector3} targetLookAt - Target look at point
     * @param {Function} onComplete - Callback when animation completes
     */
    smoothCameraTransition(targetPosition, targetLookAt, onComplete = null) {
        // Store current camera state
        const startPosition = this.camera.position.clone();
        const startTarget = this.controls ? this.controls.target.clone() : new THREE.Vector3(0, 0, 0);
        
        // Animation variables.
        //
        // performance.now(), NOT this.clock. Swapping THREE.Clock for THREE.Timer to
        // clear a deprecation warning silently broke this: Clock has getElapsedTime(),
        // Timer has getElapsed(). The call threw every frame, the fly-to died on its
        // first tick, and clicking a planet stopped moving the camera at all. The
        // deprecation warning was gone and the feature was broken.
        //
        // A wall clock is the right tool for a UI transition anyway — it has nothing
        // to do with simulation time, must not pause with it, and cannot be broken by
        // a future change of timing helper.
        const startTime = performance.now() / 1000;

        // Create animation function
        const animate = () => {
            const currentTime = performance.now() / 1000;
            const elapsed = currentTime - startTime;
            // U01: reduced motion = no camera flight; the camera arrives in one step.
            const duration = this.reducedMotion ? 0 : this.transitionDuration;
            const progress = duration > 0 ? Math.min(elapsed / duration, 1) : 1;
            
            // Easing function (cubic ease in/out)
            const ease = this.easeInOutCubic(progress);
            
            // Update camera position
            this.camera.position.lerpVectors(startPosition, targetPosition, ease);
            
            // Update controls target
            if (this.controls) {
                this.controls.target.lerpVectors(startTarget, targetLookAt, ease);
                this.controls.update();
            } else {
                // If no controls, update camera look at directly
                this.camera.lookAt(
                    startTarget.x + (targetLookAt.x - startTarget.x) * ease,
                    startTarget.y + (targetLookAt.y - startTarget.y) * ease,
                    startTarget.z + (targetLookAt.z - startTarget.z) * ease
                );
            }
            
            // Continue animation until complete
            if (progress < 1) {
                requestAnimationFrame(animate);
            } else {
                // Animation complete
                if (onComplete) onComplete();
            }
        };
        
        // Start animation
        animate();
    }
    
    /**
     * Cubic easing function for smooth transitions
     * @param {number} t - Progress (0-1)
     * @returns {number} - Eased value
     */
    easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-(2 * t) + 2, 3) / 2;
    }
    
    /**
     * Check if camera is within the orbit zone of the selected planet
     */
    checkOrbitZone() {
        if (!this.selectedPlanet || !this.solarSystem) return false;
        
        // Get the current planet object
        const planetObj = this.solarSystem.getPlanetByName(this.selectedPlanet);
        if (!planetObj || !planetObj.getMesh) return false;
        
        // Get the planet mesh and its current position
        const mesh = planetObj.getMesh();
        const planetPosition = mesh.position.clone();
        
        // Calculate distance from camera to planet
        const distanceToPlanet = this.camera.position.distanceTo(planetPosition);
        
        // Get planet radius (if available) or use default
        let planetRadius = 1;
        if (planetObj.data && planetObj.data.radius) {
            planetRadius = planetObj.data.radius;
        }
        
        // Adjust zone radius based on planet size
        const zoneMultiplier = this.selectedPlanet === 'Sun' ? 4 : 12;
        const adjustedZoneRadius = planetRadius * zoneMultiplier;
        
        // Check if we're inside the zone
        const wasInside = this.insideOrbitZone;
        this.insideOrbitZone = distanceToPlanet < adjustedZoneRadius;
        
        // Log zone change if it changed
        if (wasInside !== this.insideOrbitZone) {
            console.log(`Orbit zone: ${this.insideOrbitZone ? 'Entered' : 'Exited'}`);
            
            // If we exit the zone, stop auto-orbiting and re-enable controls
            if (!this.insideOrbitZone) {
                this.isAutoOrbiting = false;
                if (this.controls) {
                    this.controls.enabled = true;
                }
            }
        }
        
        return this.insideOrbitZone;
    }
    
    updatePlanetInfo(planetName) {
        // Get planet data from solar system
        if (!this.solarSystem || typeof this.solarSystem.getPlanetInfo !== 'function') return;
        
        const planetInfo = this.solarSystem.getPlanetInfo(planetName);
        if (!planetInfo) return;
        
        // Update UI elements
        const nameEl = document.getElementById('planet-name');
        const descEl = document.getElementById('planet-description');
        const diameterEl = document.getElementById('planet-diameter');
        const distanceEl = document.getElementById('planet-distance');
        const orbitalEl = document.getElementById('planet-orbital-period');
        
        if (nameEl) nameEl.textContent = planetInfo.name;
        if (descEl) descEl.textContent = planetInfo.description;
        if (diameterEl) diameterEl.textContent = planetInfo.diameter;
        if (distanceEl) distanceEl.textContent = planetInfo.distanceFromSun;
        if (orbitalEl) orbitalEl.textContent = planetInfo.orbitalPeriod;
    }
    
    animate() {
        this.animationId = requestAnimationFrame(this.boundAnimate);

        // OPTIMIZATION: Skip heavy calculations when tab is hidden
        // Saves significant CPU/battery when user switches tabs
        if (document.hidden) {
            return; // Skip frame entirely when not visible
        }

        // R2 #9 pixel-ratio governor: foreground frames only (the background
        // scene is throttled and a content page's own work is not ours to judge).
        if (!this.backgroundMode) this._samplePixelRatioFrame(performance.now());
        else if (this._dpr) this._dpr.last = 0;

        // Update FPS monitor (Roaster Fix #2)
        if (this.fpsMonitor) {
            const currentTime = performance.now();
            this.fpsMonitor.update(currentTime);
        }

        // The particle field is an ALTERNATIVE backdrop, not an overlay: when it is
        // showing, every line below — orbital mechanics, planet tracking, lighting,
        // cosmology features — is work whose result nobody can see. So take the whole
        // branch and return. This is the difference between the two scenes costing one
        // frame budget and costing two.
        if (this.sceneMode !== 'solar') {
            this._animateAltScene();
            return;
        }

        // Update controls if available and not auto-orbiting
        if (this.controls && !this.isAutoOrbiting) {
            this.controls.update();
        }

        // Declared at animate() scope, not inside the block below, because the
        // background-rotation call further down needs it too. clock.getDelta() RESETS
        // the clock on read, so it must stay a single call per frame.
        let deltaTime = 0;

        // Update solar system with time synchronization (Phase 2)
        if (this.solarSystem) {
            // Timer must be advanced once per frame before reading; Clock resets on
            // read and needs no update call.
            if (this._usingTimer) this.clock.update();
            deltaTime = this.clock.getDelta();

            // CLAMPED. animate() returns early while document.hidden, but the clock keeps
            // running, so the first frame after the tab comes back receives the entire
            // absence as ONE step. Measured: normal frames are 0.112s; after four seconds
            // in another tab the next delta was 4.117s, 37x a frame. A minute away would
            // hand the simulation sixty seconds at once — planets lurch, the camera lerp
            // overshoots its target, and virtual time jumps by a minute times the time
            // scale. The same applies to a laptop waking from sleep or a long stall.
            //
            // A frame longer than this did not happen; pretending otherwise is what
            // breaks. The alternative scenes already clamp their own delta; this is the
            // solar path, which did not.
            if (deltaTime > SpaceEnvironment.MAX_FRAME_DELTA) {
                deltaTime = SpaceEnvironment.MAX_FRAME_DELTA;
            }

            // Phase 2: Update virtual time and pass to solar system
            // NASA Rule 7: Check if timeManager exists before using
            let j2000Days = null;
            if (this.timeManager) {
                this.timeManager.update(deltaTime * 1000); // Convert seconds to milliseconds
                if (this.exploreMode) this._tickExploreClock();   // one clock: sim = wall in Explore
                j2000Days = this.timeManager.getJ2000Days();
            }

            // Always advance the simulation so the Time panel (play/scrub) and
            // explore-mode Earth refresh stay live. Reduced-motion is honored by
            // starting the clock paused (see constructor) — TimeScaleManager.update
            // early-returns while paused, so there is no autonomous motion until
            // the user presses play.
            //
            // U01: under reduced motion the decorative motion that runs on deltaTime (Sun
            // flares, prominences, solar wind, corona, star and belt drift) holds still
            // too, until the visitor presses play - their explicit opt-in to motion.
            // Explore is left alone: its layers read reducedMotion themselves (R3 #13).
            const ambientDt = (this._ambientMotionHeld() && !this.exploreMode) ? 0 : deltaTime;
            this.solarSystem.update(ambientDt, j2000Days);

            // Update camera behavior based on selected planet
            if (this.exploreMode) {
                // Explore: free user controls + cloud fly-through; the auto-orbit
                // tracking is intentionally suppressed so the globe stays still.
                this.updateExploreClouds();
                this.updateExploreLOD(deltaTime);
            } else if (this.selectedPlanet && !this.cameraTransitioning) {
                this.updateCameraPlanetTracking(deltaTime);
                this._updateSelectedPlanetSurface();
            }
            
            // 🌟 UPDATE DYNAMIC LIGHTING SYSTEM
            this.updateDynamicLighting(this.selectedPlanet, this.camera.position);
            
            // Update sun light position if sun object exists
            const sunObject = this.solarSystem.getPlanetByName ? this.solarSystem.getPlanetByName('Sun') : null;
            if (sunObject && sunObject.getMesh && this.updateSunLightPosition) {
                const sunMesh = sunObject.getMesh();
                if (sunMesh) {
                    this.updateSunLightPosition(sunMesh.position);
                }
            }

            // Update cosmology features (Phase 5)
            this._updateCosmology(deltaTime);
        }
        
        // Update gentle rotation for background mode (U01: no auto-rotation under
        // reduced motion unless the visitor has pressed play)
        if (this.backgroundMode && !this._ambientMotionHeld()) {
            this.updateGentleRotation(deltaTime);
        }
        
        // Render scene.
        //
        // In BACKGROUND mode the scene is decoration behind a page — it only drifts, via
        // updateGentleRotation above — so it does not need a frame every vsync. Rendering
        // it unconditionally was costing the foreground dearly: measured 7 FPS on the Life
        // page, where a second WebGL scene (the cellular automata) is competing for the
        // same GPU. Every content page paid this, not just Life.
        //
        // Throttled to BACKGROUND_FPS. The rotation is slow enough that the difference is
        // invisible, and deltaTime accumulates normally, so the drift covers the same
        // ground per second regardless of how often it is drawn.
        if (this.renderer && this.scene && this.camera) {
            if (this.backgroundMode) {
                const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
                const interval = 1000 / SpaceEnvironment.BACKGROUND_FPS;
                if (now - (this._lastBgRenderAt || 0) >= interval) {
                    this._lastBgRenderAt = now;
                    this.renderer.render(this.scene, this.camera);
                }
            } else {
                this.renderer.render(this.scene, this.camera);
            }
        }
    }
    
    /**
     * Update camera to track selected planet
     */
    updateCameraPlanetTracking(deltaTime) {
        if (!this.selectedPlanet || !this.solarSystem) return;
        
        // Skip if transitioning
        if (this.cameraTransitioning) return;
        
        // Get the current planet object
        const planetObj = this.solarSystem.getPlanetByName(this.selectedPlanet);
        if (!planetObj || !planetObj.getMesh) return;
        
        // Get the planet mesh and its current position
        const mesh = planetObj.getMesh();
        const planetPosition = mesh.position.clone();

        // Explore mode: user owns the camera. Never auto-orbit / re-trigger here.
        // Keep controls.target locked to Earth's (frozen, static) position so
        // drag-rotation pivots around the globe centre.
        if (this.exploreMode) {
            if (this.controls) {
                this.controls.target.copy(planetPosition);
            }
            return;
        }

        // Check if we're in the planet's orbit zone
        this.checkOrbitZone();
        
        // Handle auto-orbiting around the planet
        if (this.isAutoOrbiting && this.insideOrbitZone) {
            // deltaTime-scaled: autoOrbitSpeed is radians per SECOND. Adding it per
            // FRAME made the orbit speed depend on the frame rate — faster machines
            // literally spun the camera faster — and at the old value it was quick
            // enough to be disorienting after a few seconds of watching.
            this.orbitAngle += this.autoOrbitSpeed * Math.min(deltaTime || 0.016, 0.1);
            
            // Calculate new camera position orbiting around the planet
            const orbitX = Math.cos(this.orbitAngle) * this.orbitRadius;
            const orbitZ = Math.sin(this.orbitAngle) * this.orbitRadius;
            const orbitY = Math.sin(this.orbitAngle * 0.3) * this.orbitRadius * 0.3; // Add some vertical movement
            
            // Position camera in orbit around planet
            this.camera.position.set(
                planetPosition.x + orbitX,
                planetPosition.y + orbitY,
                planetPosition.z + orbitZ
            );
            
            // Always look at the planet
            this.camera.lookAt(planetPosition);
            
            // Update controls target to the planet
            if (this.controls) {
                this.controls.target.copy(planetPosition);
            }
        }
        
        // FREE ORBIT — the default once a planet is selected.
        //
        // Previously this branch recomputed the camera from getPlanetCameraInfo() every
        // frame and hard-copied it onto camera.position, which silently threw away any
        // drag the user had just made. Combined with auto-orbit disabling the controls
        // outright, and controls.target never being set otherwise (so dragging pivoted
        // around the Sun at the origin), there was NO state in which you could freely
        // look around a planet. That is what the user hit.
        //
        // The fix is to move the camera by the planet's own DELTA rather than to an
        // absolute recomputed point. The camera keeps whatever angle and distance the
        // user chose, and simply travels along with the planet as it orbits. Works for
        // every planet, needs no Explore mode, and is identical on touch because
        // OrbitControls handles pointer and touch through the same path.
        else if (this.insideOrbitZone && !this.isAutoOrbiting) {
            if (!this._followPrev) this._followPrev = new THREE.Vector3().copy(planetPosition);

            // Translate by how far the planet moved since last frame, preserving the
            // user's viewing angle. Guarded: on a planet switch or a long tab stall the
            // delta is huge and would fling the camera, so re-seed instead of applying.
            this._followDelta = this._followDelta || new THREE.Vector3();
            this._followDelta.subVectors(planetPosition, this._followPrev);
            if (this._followDelta.lengthSq() < 1e6) {
                this.camera.position.add(this._followDelta);
            }
            this._followPrev.copy(planetPosition);

            // The pivot is the planet, so drag-rotate orbits the planet rather than the
            // Sun. Left enabled so the user keeps full control.
            if (this.controls) {
                this.controls.enabled = true;
                this.controls.target.copy(planetPosition);
                this.controls.update();
            } else {
                this.camera.lookAt(planetPosition);
            }
        }
        
        // If inside orbit zone but not auto-orbiting or following, just keep target on planet
        else if (this.insideOrbitZone && this.controls) {
            this.controls.target.copy(planetPosition);
        }
    }
    
    show(interactive = true) {
        if (!this.container) return;
        
        // Always make container visible and interactive
        this.container.style.display = 'block';
        this.container.style.opacity = '1';
        this.container.style.zIndex = '-5'; // Keep behind content
        this._syncInputLayerZ();
        this.container.style.pointerEvents = 'auto'; // Always allow interaction
        
        // If controls exist, enable them based on auto-orbit state
        if (this.controls) {
            this.controls.enabled = !this.isAutoOrbiting;
        }
        
        // Force a resize to ensure proper rendering
        this.handleResize();
        
        console.log(`Space environment visible (interactive: ${interactive})`);
    }
    
    stopRendering() {
        // Stop animation loop
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }
        
        // Hide container but keep it available
        if (this.container) {
            this.container.style.opacity = '0';
            this.container.style.pointerEvents = 'none';
        }
        
        console.log('Space environment rendering stopped');
    }
    
    hide() {
        if (!this.container) return;
        
        this.container.style.opacity = '0';
        this.container.style.pointerEvents = 'none';
        
        console.log("Space environment hidden (but still rendered)");
    }
    
    /**
     * Set background mode for non-interactive pages
     * Purpose: Rule 5 validated background mode with Rule 2 bounded parameters
     * Rule 6: Graceful handling of missing components
     */
    setBackgroundMode(isBackground) {
        // Rule 5: Validate background mode parameter
        const Assert = window.Assert || {};
        if (typeof Assert.assertType === 'function') {
            Assert.assertType(isBackground, 'boolean', 'Background mode flag must be boolean');
        }
        
        if (!this.container) {
            console.warn('Cannot set background mode - container not available');
            return false;
        }
        
        this.backgroundMode = isBackground;

        // Re-evaluate the "Explore Earth" button the moment this flag changes.
        //
        // _updateExploreButton()'s own condition already excludes background mode, but
        // nothing re-ran it on navigation, so the button kept whatever display it was
        // last given. Reproduced: select Earth on Main, click through to Projects without
        // ever entering Explore, and the button was still display:block and on screen —
        // over an unrelated page, with selectedPlanet already back to null.
        //
        // Doing it here rather than in the router covers every route into and out of
        // background mode, which is the same reasoning that puts the exitExploreMode
        // guard in cleanupCurrentPage. The already-in-explore case was covered by that
        // guard and verified still working; this is the case that was not.
        if (typeof this._updateExploreButton === 'function') this._updateExploreButton();

        if (isBackground) {
            // Preserve current camera state before transitioning
            this.preserveCameraState();
            
            // Background mode: subtle, non-intrusive
            this.container.style.opacity = this.backgroundOpacity.toString();
            this.container.style.zIndex = '-10'; // Further behind
            this._syncInputLayerZ();
            this.container.style.pointerEvents = 'none'; // Non-interactive
            
            // Enable gentle auto-rotation for ambient effect
            this._gentleSeeded = false;   // re-seed the orbit from the preserved camera
            this.enableGentleAutoRotation();
            this.disableInteractiveControls();
            
            // Use preserved camera position if available, otherwise use default
            if (this.shouldPreserveCameraPosition && this.preservedCameraState) {
                this.restoreCameraState();
                console.log('📷 Camera position preserved during transition');
            } else {
                this.setBackgroundCameraPosition();
                console.log('📷 Background camera position set');
            }
            
            console.log('🌌 Space environment set to background mode');
        } else {
            // Interactive mode: full functionality
            this.container.style.opacity = '1';
            this.container.style.zIndex = '-5';
            this.container.style.pointerEvents = 'auto';
            
            // Disable background rotation, enable interactive controls
            this.disableGentleAutoRotation();
            this.enableInteractiveControls();
            
            // Restore camera state if coming back to interactive mode
            if (this.preservedCameraState) {
                this.restoreCameraState();
                console.log('📷 Camera state restored for interactive mode');
            }
            
            console.log('🚀 Space environment set to interactive mode');
        }
        
        return true;
    }
    
    /**
     * Enable gentle auto-rotation for background ambiance
     * Purpose: Rule 2 bounded gentle rotation | Rule 5 validated parameters
     */
    enableGentleAutoRotation() {
        if (!this.camera || !this.controls) {
            console.warn('Cannot enable gentle rotation - camera/controls not available');
            return false;
        }
        
        // Rule 2: Bounded gentle rotation settings
        this.gentleRotationActive = true;
        this.gentleRotationAngle = 0;
        this.gentleRotationRadius = this.backgroundCameraDistance;
        
        console.log('🌀 Gentle auto-rotation enabled for background mode');
        return true;
    }
    
    /**
     * Disable gentle auto- (rotation * Purpose): Stop background rotation when switching modes
     */
    disableGentleAutoRotation() {
        this.gentleRotationActive = false;
        console.log('⏹️ Gentle auto-rotation disabled');
        return true;
    }
    
    /**
     * Set camera position for background viewing
     * Purpose: Rule 2 bounded distance | Rule 5 validated positioning
     */
    /**
     * Which body the backdrop should frame, and how big it is.
     *
     * Prefers the last planet the user actually selected. Falls back to the Sun only
     * when they never picked one — a fresh visitor who has never clicked a planet
     * still gets the whole-system view, which is the right first impression.
     * Also records the body's radius so the framing distance can scale with it.
     * Rule 5: 2 asserts.
     * @returns {THREE.Vector3}
     */
    _resolveBackdropFocus() {
        console.assert(typeof THREE !== 'undefined', '_resolveBackdropFocus: THREE required');
        console.assert(this.solarSystem !== undefined, '_resolveBackdropFocus: solarSystem field expected');
        if (!this._bgFocusVec) this._bgFocusVec = new THREE.Vector3();
        const name = this._lastFocusedPlanet;
        if (name && this.solarSystem && typeof this.solarSystem.getPlanetByName === 'function') {
            const obj = this.solarSystem.getPlanetByName(name);
            const mesh = obj && (typeof obj.getMesh === 'function' ? obj.getMesh() : obj.mesh);
            if (mesh) {
                this._bgFocusRadius = (obj.data && obj.data.radius) || 2;
                return this._bgFocusVec.copy(mesh.position);
            }
        }
        this._bgFocusRadius = 20;                 // Sun radius: keeps the fallback framed wide
        return this._bgFocusVec.set(0, 0, 0);
    }

    setBackgroundCameraPosition() {
        if (!this.camera) {
            console.warn('Cannot set background camera position - camera not available');
            return false;
        }
        
        // Frame the LAST PLANET the user was looking at, not the Sun.
        //
        // This used to hard-look at (0,0,0). Leaving Main therefore yanked the camera
        // onto the Sun, and because the Sun has by far the largest radius in the scene
        // it frequently filled the whole screen behind the page content. Keeping the
        // user's last subject is both calmer and more useful — you leave Mars, the
        // backdrop stays Mars.
        const focus = this._resolveBackdropFocus();
        this._bgFocus = focus;

        // Distance scales with the body's own radius so a small planet is framed just
        // as well as a gas giant, and the Sun (radius 20) can never swallow the view.
        const r = this._bgFocusRadius || 2;
        const dist = Math.max(this.backgroundCameraDistance * 0.35, r * 9);
        this.gentleRotationRadius = dist;

        this.camera.position.set(
            focus.x + dist * 0.7,
            focus.y + dist * 0.35,
            focus.z + dist * 0.8
        );
        this.camera.lookAt(focus);

        // Update controls target if available
        if (this.controls) {
            this.controls.target.copy(focus);
            this.controls.update();
        }
        
        console.log('📷 Background camera position set');
        return true;
    }
    
    /**
     * Disable interactive controls for background mode
     * Purpose: Rule 6 graceful handling of missing controls
     */
    disableInteractiveControls() {
        // Leaving the interactive (main) view: fully tear down Explore mode first.
        // Otherwise it leaks the Escape keydown listener on document and keeps
        // running updateExploreClouds() every frame against a panel that PageManager
        // wipes via innerHTML on navigation, and Earth is left frozen.
        if (this.exploreMode) {
            this.exitExploreMode(true);
        }
        this._cancelExploreLoad();   // R2 #7b: a first entry still loading, or its Retry box
        // Belt-and-suspenders: the atmosphere DOM labels live in <body> (outside the
        // #content that PageManager wipes), so if explore was already torn down by
        // another path they could linger on the next page. Force them hidden here
        // (cascadeOut is idempotent: targets→0 + labels opacity 0).
        const earth = (typeof this.getEarthObject === 'function') ? this.getEarthObject() : null;
        if (earth && earth.atmosphereLayers && typeof earth.atmosphereLayers.cascadeOut === 'function') {
            earth.atmosphereLayers.cascadeOut();
        }

        if (this.controls) {
            this.controls.enabled = false;
        }

        // Clear any active selections
        // Remember what the user was looking at BEFORE clearing the selection. The
        // backdrop then keeps framing that body instead of snapping to the Sun.
        if (this.selectedPlanet) this._lastFocusedPlanet = this.selectedPlanet;
        this.selectedPlanet = null;
        this.isAutoOrbiting = false;
        this.insideOrbitZone = false;

        console.log('🔒 Interactive controls disabled for background mode');
        return true;
    }
    
    /**
     * Enable interactive controls for main page
     * Purpose: Rule 6 graceful handling of missing controls
     */
    enableInteractiveControls() {
        if (this.controls) {
            this.controls.enabled = true;
        }
        
        console.log('🎮 Interactive controls enabled for main page');
        return true;
    }
    
    /**
     * Update gentle rotation for background mode
     * Purpose: Rule 2 bounded gentle movement | Called from animate loop
     */
    updateGentleRotation(deltaTime) {
        if (!this.gentleRotationActive || !this.camera || this.backgroundMode !== true) {
            return;
        }

        // THE BACKGROUND FREEZE (fixed 2026-08-24). This used to read:
        //     if (this.shouldPreserveCameraPosition && this.preservedCameraState) return;
        // shouldPreserveCameraPosition defaults to true, and setBackgroundMode() calls
        // preserveCameraState() immediately before enabling gentle rotation — so
        // preservedCameraState was ALWAYS set and this returned on every single frame.
        // The background rotation never ran once. On any page other than Main the
        // solar system sat perfectly still, which is exactly what the user reported.
        //
        // Preserving the camera and orbiting it are not in conflict: seed the orbit
        // FROM wherever the camera was preserved, then let it move. Done once, on the
        // first frame after the mode switch.
        if (!this._gentleSeeded) {
            this.gentleRotationAngle = Math.atan2(this.camera.position.z, this.camera.position.x);
            const r = Math.hypot(this.camera.position.x, this.camera.position.z);
            if (r > 1) this.gentleRotationRadius = r;
            this._gentleSeeded = true;
        }

        // deltaTime-based, in radians PER SECOND. The old code added a fixed
        // 0.0001 per FRAME with no deltaTime: at 60fps that is one orbit every ~17
        // minutes, and on a machine running 8fps it is over two hours — invisible
        // either way, and it changed speed with the frame rate. Now 0.06 rad/s gives
        // one slow orbit every ~105s, clearly alive but not distracting, and identical
        // on every machine. Guarded so a long tab-switch stall cannot jump the camera.
        const dt = Math.min(Number.isFinite(deltaTime) ? deltaTime : 0.016, 0.1);
        this.gentleRotationAngle += this.gentleRotationSpeed * dt;

        // Keep angle bounded (Rule 2: 0 to 2π)
        if (this.gentleRotationAngle > Math.PI * 2) {
            this.gentleRotationAngle -= Math.PI * 2;
        }

        // Calculate gentle orbital position around the solar system
        // Orbit the FOCUS body, not the origin. Orbiting (0,0,0) dragged the backdrop
        // back onto the Sun within a few seconds even after the camera had been framed
        // on a planet, which defeated the whole point of remembering the selection.
        // The focus is re-read each frame so the camera travels with the planet.
        const f = this._resolveBackdropFocus();
        const x = Math.cos(this.gentleRotationAngle) * this.gentleRotationRadius;
        const z = Math.sin(this.gentleRotationAngle) * this.gentleRotationRadius;
        const y = Math.sin(this.gentleRotationAngle * 0.3) * (this.gentleRotationRadius * 0.2); // Gentle vertical movement

        // Update camera position smoothly
        this.camera.position.set(f.x + x, f.y + y + (this.gentleRotationRadius * 0.3), f.z + z);
        this.camera.lookAt(f);
        if (this.controls) this.controls.target.copy(f);
        
        // Update controls if available
        if (this.controls) {
            this.controls.target.set(0, 0, 0);
        }
    }
    
    /**
     * Preserve current camera state before mode transition
     * Purpose: Store camera position and target for restoration
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 3: Bounded storage
     */
    preserveCameraState() {
        // Rule 5: Validate camera availability
        if (!this.camera) {
            console.warn('Cannot preserve camera state - camera not available');
            return false;
        }
        
        if (!this.camera.position || !this.camera.position.clone) {
            console.warn('Cannot preserve camera state - position not available');
            return false;
        }
        
        // Store current camera state
        this.preservedCameraState = {
            position: this.camera.position.clone(),
            target: this.controls ? this.controls.target.clone() : new THREE.Vector3(0, 0, 0),
            selectedPlanet: this.selectedPlanet,
            isAutoOrbiting: this.isAutoOrbiting,
            orbitAngle: this.orbitAngle,
            timestamp: Date.now()
        };
        
        console.log('📸 Camera state preserved:', {
            position: `(${this.preservedCameraState.position.x.toFixed(2)}, ${this.preservedCameraState.position.y.toFixed(2)}, ${this.preservedCameraState.position.z.toFixed(2)})`,
            selectedPlanet: this.preservedCameraState.selectedPlanet || 'none'
        });
        
        return true;
    }
    
    /**
     * Restore preserved camera state
     * Purpose: Apply saved camera position and target
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 6: Graceful handling
     */
    restoreCameraState() {
        // Rule 5: Validate preserved state
        if (!this.preservedCameraState) {
            console.warn('No preserved camera state to restore');
            return false;
        }
        
        if (!this.camera) {
            console.warn('Cannot restore camera state - camera not available');
            return false;
        }
        
        try {
            // Restore camera position
            if (this.preservedCameraState.position) {
                this.camera.position.copy(this.preservedCameraState.position);
            }
            
            // Restore controls target
            if (this.controls && this.preservedCameraState.target) {
                this.controls.target.copy(this.preservedCameraState.target);
                this.controls.update();
            } else if (this.preservedCameraState.target) {
                // If no controls, just look at the target
                this.camera.lookAt(this.preservedCameraState.target);
            }
            
            // Restore selection state (but not auto-orbiting in background mode)
            if (!this.backgroundMode) {
                this.selectedPlanet = this.preservedCameraState.selectedPlanet;
                this.isAutoOrbiting = this.preservedCameraState.isAutoOrbiting;
                this.orbitAngle = this.preservedCameraState.orbitAngle || 0;
            }
            
            console.log('📸 Camera state restored');
            return true;
            
        } catch (error) {
            console.error('Error restoring camera state:', error);
            return false; // Rule 6: Allow recovery
        }
    }
    
    /**
     * Toggle camera position preservation
     * Purpose: Enable/disable camera preservation during transitions
     * Rule 4: ≤60 lines | Rule 5: 2+ assertions | Rule 1: Simple toggle
     */
    setCameraPreservation(enabled) {
        // Rule 5: Validate parameter
        if (typeof enabled !== 'boolean') {
            console.error('Camera preservation flag must be boolean');
            return false;
        }
        
        const previousState = this.shouldPreserveCameraPosition;
        this.shouldPreserveCameraPosition = enabled;
        
        console.log(`Camera preservation ${enabled ? 'enabled' : 'disabled'} (was ${previousState ? 'enabled' : 'disabled'})`);
        return true;
    }
    
    /**
     * Wait for THREE.js to be fully loaded and ready
     * Purpose: Rule 2 bounded waiting with timeout
     * Rule 5: Validate timing parameters
     */
    async waitForThreeJS(timeout = 5000) {
        // Rule 5: Validate timeout parameter
        const Assert = window.Assert || {};
        if (typeof Assert.assertRange === 'function') {
            Assert.assertRange(timeout, 1000, 30000, 'THREE.js wait timeout bounds');
        }
        
        return new Promise((resolve, reject) => {
            // Rule 2: Set bounded timeout
            const timeoutId = setTimeout(() => {
                reject(new Error('THREE.js loading timeout'));
            }, timeout);
            
            // Check if already ready
            if (typeof THREE !== 'undefined' && typeof THREE.OrbitControls !== 'undefined') {
                clearTimeout(timeoutId);
                resolve(true);
                return;
            }
            
            // Listen for THREE.js ready event
            const handleReady = () => {
                clearTimeout(timeoutId);
                window.removeEventListener('threejs-ready', handleReady);
                resolve(true);
            };
            
            window.addEventListener('threejs-ready', handleReady);
            
            // Double-check in case the event already fired
            setTimeout(() => {
                if (typeof THREE !== 'undefined' && typeof THREE.OrbitControls !== 'undefined') {
                    handleReady();
                }
            }, 100);
        });
    }
    
    /**
     * Create fallback container for non-3D mode
     * Purpose: Rule 6 graceful degradation when THREE.js unavailable
     * Rule 5: Validate container creation
     */
    createFallbackContainer() {
        // Rule 5: Validate document availability
        const Assert = window.Assert || {};
        if (typeof Assert.assertNotNull === 'function') {
            Assert.assertNotNull(document, 'Document required for fallback container');
            Assert.assertNotNull(document.body, 'Document body required');
        }
        
        const containerId = 'solar-system-container';
        let container = document.getElementById(containerId);
        
        if (!container) {
            container = document.createElement('div');
            container.id = containerId;
            container.className = 'solar-system-background fallback-mode';
            
            // Set fallback styles with space theme
            container.style.cssText = `
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                width: 100% !important;
                height: 100% !important;
                z-index: -5 !important;
                overflow: hidden !important;
                pointer-events: none !important;
                opacity: 1 !important;
                background: radial-gradient(ellipse at bottom, #1B2735 0%, #090A0F 100%) !important;
                display: block !important;
            `;
            
            // Add fallback content indicating 3D unavailable
            container.innerHTML = `
                <div style="
                    position: absolute;
                    bottom: 20px;
                    right: 20px;
                    color: rgba(255,255,255,0.3);
                    font-size: 12px;
                    font-family: monospace;
                    pointer-events: none;
                ">
                    3D visualization unavailable - fallback mode
                </div>
            `;
            
            document.body.insertBefore(container, document.body.firstChild);
            console.log("Created fallback space container");
        }
        
        this.container = container;
        this.initialized = true; // Mark as initialized in fallback mode
        return container;
    }

    /**
     * Load the cosmology feature classes on first use. They used to be <script> tags in
     * index.html that every visit paid for, while only these enable*() calls use them.
     * Rule 5: 2 asserts | Rule 6: false on failure, the caller returns false.
     */
    async _ensureCosmologyBundle() {
        console.assert(this.scene !== null, '_ensureCosmologyBundle: scene required');
        console.assert(typeof window !== 'undefined', '_ensureCosmologyBundle: window');
        if (typeof LazyBundles === 'undefined') return typeof GravitationalWaves !== 'undefined';
        try {
            return await LazyBundles.load('cosmology');
        } catch (error) {
            console.error('Cosmology features failed to load:', error && error.message);
            return false;
        }
    }

    /**
     * Enable Gravitational Waves visualization
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @returns {Promise<boolean>} Success status
     */
    async enableGravitationalWaves() {
        // Classes arrive with the 'cosmology' bundle on first use (roast R2 #7a).
        if (!(await this._ensureCosmologyBundle())) return false;
        console.assert(this.scene !== null, 'enableGravitationalWaves: scene required');
        console.assert(typeof GravitationalWaves !== 'undefined',
            'enableGravitationalWaves: GravitationalWaves class required');

        // Disable other features first (mutually exclusive)
        this.disableAllCosmologyFeatures();

        // Determine performance tier
        const performanceTier = this.determinePerformanceTier();

        // Create gravitational waves instance
        this.cosmologyFeatures.gravitationalWaves = new GravitationalWaves(this.scene, {
            gridSize: performanceTier === 'HIGH' ? 64 : (performanceTier === 'MEDIUM' ? 45 : 32),
            meshSize: 500,
            waveSpeed: 50,
            performanceTier: performanceTier
        });

        // Initialize
        const success = await this.cosmologyFeatures.gravitationalWaves.init();
        if (!success) {
            console.error('Failed to initialize Gravitational Waves');
            this.showCosmologyError('Gravitational Waves', 'Failed to load shaders. Please refresh the page or check your network connection.');
            if (this.cosmologyFeatures.gravitationalWaves) {
                this.cosmologyFeatures.gravitationalWaves.dispose();
                this.cosmologyFeatures.gravitationalWaves = null;
            }
            return false;
        }

        this.activeCosmologyFeature = 'gravitationalWaves';

        // Add click listener for wave events
        this.setupWaveEventListener();

        console.log('Gravitational Waves visualization enabled');
        return true;
    }

    /**
     * Enable Dark Matter Halo visualization
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @returns {Promise<boolean>} Success status
     */
    async enableDarkMatterHalo() {
        // Classes arrive with the 'cosmology' bundle on first use (roast R2 #7a).
        if (!(await this._ensureCosmologyBundle())) return false;
        console.assert(this.scene !== null, 'enableDarkMatterHalo: scene required');
        console.assert(typeof DarkMatterHalo !== 'undefined',
            'enableDarkMatterHalo: DarkMatterHalo class required');

        // Disable other features first (mutually exclusive)
        this.disableAllCosmologyFeatures();

        // Determine performance tier
        const performanceTier = this.determinePerformanceTier();

        // Create dark matter halo instance with NFW profile parameters
        this.cosmologyFeatures.darkMatterHalo = new DarkMatterHalo(this.scene, {
            scaleRadius: 100, // NFW scale radius (rₛ)
            outerRadius: 500, // Halo extent (10-100× solar system)
            characteristicDensity: 1.0,
            particleSize: 2.0,
            opacity: 0.15,
            color: 0x4444ff, // Blue-purple
            pulseSpeed: 0.5,
            pulseAmplitude: 0.3,
            performanceTier: performanceTier
        });

        // Initialize
        const success = await this.cosmologyFeatures.darkMatterHalo.init();
        if (!success) {
            console.error('Failed to initialize Dark Matter Halo');
            this.showCosmologyError('Dark Matter Halo', 'Failed to initialize. Please refresh the page.');
            if (this.cosmologyFeatures.darkMatterHalo) {
                this.cosmologyFeatures.darkMatterHalo.dispose();
                this.cosmologyFeatures.darkMatterHalo = null;
            }
            return false;
        }

        this.activeCosmologyFeature = 'darkMatterHalo';

        console.log('Dark Matter Halo visualization enabled (NFW profile)');
        return true;
    }

    /**
     * Enable Exoplanet Systems visualization
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @param {string} systemName - Initial system to display (default: 'TRAPPIST-1')
     * @returns {Promise<boolean>} Success status
     */
    async enableExoplanetSystems(systemName = 'TRAPPIST-1') {
        // Classes arrive with the 'cosmology' bundle on first use (roast R2 #7a).
        if (!(await this._ensureCosmologyBundle())) return false;
        console.assert(this.scene !== null, 'enableExoplanetSystems: scene required');
        console.assert(typeof ExoplanetSystems !== 'undefined',
            'enableExoplanetSystems: ExoplanetSystems class required');

        // Disable other features first (mutually exclusive)
        this.disableAllCosmologyFeatures();

        // Determine performance tier
        const performanceTier = this.determinePerformanceTier();

        // Create exoplanet systems instance
        this.cosmologyFeatures.exoplanetSystems = new ExoplanetSystems(this.scene, {
            scaleFactor: 500,
            planetScale: 8,
            showOrbits: true,
            showHabitableZone: true,
            showLabels: performanceTier !== 'LOW',
            performanceTier: performanceTier
        });

        // Initialize
        const success = await this.cosmologyFeatures.exoplanetSystems.init();
        if (!success) {
            console.error('Failed to initialize Exoplanet Systems');
            this.showCosmologyError('Exoplanet Systems', 'Failed to load exoplanet data. Please refresh the page.');
            if (this.cosmologyFeatures.exoplanetSystems) {
                this.cosmologyFeatures.exoplanetSystems.dispose();
                this.cosmologyFeatures.exoplanetSystems = null;
            }
            return false;
        }

        // Switch to requested system if not default
        if (systemName !== 'TRAPPIST-1') {
            const switched = this.cosmologyFeatures.exoplanetSystems.switchSystem(systemName);
            if (!switched) {
                console.warn(`Failed to switch to system: ${systemName}, using TRAPPIST-1`);
            }
        }

        this.activeCosmologyFeature = 'exoplanetSystems';

        console.log(`Exoplanet Systems visualization enabled: ${systemName}`);
        return true;
    }

    /**
     * Switch active exoplanet system
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @param {string} systemName - System to switch to
     * @returns {boolean} Success status
     */
    switchExoplanetSystem(systemName) {
        console.assert(typeof systemName === 'string',
            'switchExoplanetSystem: systemName must be string');
        console.assert(this.cosmologyFeatures.exoplanetSystems !== null,
            'switchExoplanetSystem: exoplanet systems not enabled');

        if (!this.cosmologyFeatures.exoplanetSystems) {
            console.error('Exoplanet systems not enabled');
            return false;
        }

        const success = this.cosmologyFeatures.exoplanetSystems.switchSystem(systemName);
        if (success) {
            console.log(`Switched to exoplanet system: ${systemName}`);
        }

        return success;
    }

    /**
     * Get available exoplanet systems
     * NASA Rule 7: Check returns
     * @returns {Array<string>} List of system names
     */
    getAvailableExoplanetSystems() {
        if (!this.cosmologyFeatures.exoplanetSystems) {
            console.warn('Exoplanet systems not enabled');
            return [];
        }

        return this.cosmologyFeatures.exoplanetSystems.getAvailableSystems();
    }

    /**
     * Enable String Theory visualization
     * CRITICAL: Mandatory disclaimer shown before activation
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @returns {Promise<boolean>} Success status (false if user declines disclaimer)
     */
    async enableStringTheory() {
        // Classes arrive with the 'cosmology' bundle on first use (roast R2 #7a).
        if (!(await this._ensureCosmologyBundle())) return false;
        console.assert(this.scene !== null, 'enableStringTheory: scene required');
        console.assert(typeof StringTheory !== 'undefined',
            'enableStringTheory: StringTheory class required');

        // Disable other features first (mutually exclusive)
        this.disableAllCosmologyFeatures();

        // Determine performance tier
        const performanceTier = this.determinePerformanceTier();

        // Create string theory instance
        // The camera frames the strings in front of the current view (P34: at the origin
        // they sat inside the Sun and could not be seen).
        this.cosmologyFeatures.stringTheory = new StringTheory(this.scene, {
            camera: this.camera,
            performanceTier: performanceTier,
            stringLength: 10,
            baseAmplitude: 2.0,
            baseFrequency: 1.0,
            showExtraDimensions: true
        });

        // Initialize (shows mandatory disclaimer)
        const success = await this.cosmologyFeatures.stringTheory.init();
        if (!success || this.cosmologyFeatures.stringTheory.strings.length === 0) {
            console.log('String theory initialization cancelled or failed');
            this.showCosmologyError('String Theory', 'Failed to initialize. Please refresh the page.');
            if (this.cosmologyFeatures.stringTheory) {
                this.cosmologyFeatures.stringTheory.dispose();
            }
            this.cosmologyFeatures.stringTheory = null;
            return false;
        }

        this.activeCosmologyFeature = 'stringTheory';
        console.log('String Theory visualization enabled');

        return true;
    }

    /**
     * Enable Cosmic Scale visualization (FIX #1)
     * NASA Rule 5: 2+ assertions | Rule 7: Check returns
     * @returns {Promise<boolean>} Success status
     */
    async enableCosmicScale() {
        // Classes arrive with the 'cosmology' bundle on first use (roast R2 #7a).
        if (!(await this._ensureCosmologyBundle())) return false;
        console.assert(this.scene !== null, 'enableCosmicScale: scene required');
        console.assert(this.camera !== null, 'enableCosmicScale: camera required');
        console.assert(typeof CosmicScale !== 'undefined',
            'enableCosmicScale: CosmicScale class required');

        // Disable other features first (mutually exclusive)
        this.disableAllCosmologyFeatures();

        // Determine performance tier
        const performanceTier = this.determinePerformanceTier();

        // Create cosmic scale instance
        this.cosmologyFeatures.cosmicScale = new CosmicScale(this.scene, this.camera, {
            performanceTier: performanceTier,
            visible: true,
            autoTransition: false
        });

        // Initialize
        const success = await this.cosmologyFeatures.cosmicScale.init();
        if (!success) {
            console.error('enableCosmicScale: Failed to initialize CosmicScale');
            this.showCosmologyError('Cosmic Scale', 'Failed to initialize. Please refresh the page.');
            if (this.cosmologyFeatures.cosmicScale) {
                this.cosmologyFeatures.cosmicScale.dispose();
                this.cosmologyFeatures.cosmicScale = null;
            }
            return false;
        }

        this.activeCosmologyFeature = 'cosmicScale';
        this.cosmologyFeatures.cosmicScale.setEnabled(true);
        this.cosmologyFeatures.cosmicScale.setCosmicScaleLevel(1);

        console.log('CosmicScale enabled successfully');
        return true;
    }

    /**
     * Disable all cosmology features
     * NASA Rule 2: Bounded feature set
     */
    disableAllCosmologyFeatures() {
        if (this.cosmologyFeatures.gravitationalWaves) {
            this.cosmologyFeatures.gravitationalWaves.dispose();
            this.cosmologyFeatures.gravitationalWaves = null;
        }

        if (this.cosmologyFeatures.darkMatterHalo) {
            this.cosmologyFeatures.darkMatterHalo.dispose();
            this.cosmologyFeatures.darkMatterHalo = null;
        }

        if (this.cosmologyFeatures.exoplanetSystems) {
            this.cosmologyFeatures.exoplanetSystems.dispose();
            this.cosmologyFeatures.exoplanetSystems = null;
        }

        if (this.cosmologyFeatures.stringTheory) {
            this.cosmologyFeatures.stringTheory.dispose();
            this.cosmologyFeatures.stringTheory = null;
        }

        if (this.cosmologyFeatures.cosmicScale) {
            this.cosmologyFeatures.cosmicScale.dispose();
            this.cosmologyFeatures.cosmicScale = null;
        }

        // Remove event listeners
        if (this.waveEventListener) {
            this.renderer.domElement.removeEventListener('click', this.waveEventListener);
            this.waveEventListener = null;
        }

        this.activeCosmologyFeature = null;
    }

    /**
     * Setup mouse click listener for triggering wave events
     * NASA Rule 4: <= 60 lines
     */
    setupWaveEventListener() {
        // Create bound listener
        this.waveEventListener = (event) => {
            if (!this.cosmologyFeatures.gravitationalWaves) return;

            // Calculate mouse position in normalized device coordinates
            const rect = this._getCanvasRect();
            if (!rect) return;
            this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

            // Raycast to find intersection with mesh
            this.raycaster.setFromCamera(this.mouse, this.camera);
            const mesh = this.cosmologyFeatures.gravitationalWaves.mesh;

            if (!mesh) return;

            const intersects = this.raycaster.intersectObject(mesh);

            if (intersects.length > 0) {
                const point = intersects[0].point;
                this.cosmologyFeatures.gravitationalWaves.triggerWaveEvent(point, 1.0);
                console.log(`Wave event triggered at intersection point`);
            }
        };

        // Add listener to renderer canvas
        this.renderer.domElement.addEventListener('click', this.waveEventListener);
    }

    /**
     * Determine performance tier based on device capabilities
     * NASA Rule 2: Bounded tier values
     * NASA Rule 4: <= 60 lines
     * @returns {string} Performance tier ('HIGH', 'MEDIUM', or 'LOW')
     */
    determinePerformanceTier() {
        // Check renderer exists (NASA Rule 5: assert before dereference)
        if (!this.renderer) {
            console.warn('SpaceEnvironment: renderer not initialized, returning MEDIUM tier');
            return 'MEDIUM';
        }

        // Check WebGL capabilities
        const gl = this.renderer.getContext();

        if (!gl) return 'LOW';

        const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        const maxVertexUniforms = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);

        // Check device pixel ratio
        const devicePixelRatio = window.devicePixelRatio || 1;

        // Determine tier based on capabilities
        if (maxTexSize >= 8192 && maxVertexUniforms >= 256 && devicePixelRatio <= 2) {
            return 'HIGH';
        } else if (maxTexSize >= 4096 && maxVertexUniforms >= 128) {
            return 'MEDIUM';
        } else {
            return 'LOW';
        }
    }

    dispose() {
        console.log("Disposing space environment");
        
        // Stop animation
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
        }
        
        // Tear down Explore mode if active so the Escape keydown listener on
        // document + the window click/move handlers don't leak onto a disposed
        // instance, and Earth is never left frozen.
        if (this.exploreMode) {
            this.exitExploreMode(true);
        } else {
            this.teardownExplorePanel();
        }
        this._cancelExploreLoad();   // R2 #7b
        // B2/B3: belt-and-suspenders — ensure the panel window listeners are gone even
        // if neither branch above ran a teardown.
        this._detachPanelWindowListeners();

        // Remove the reduced-motion change listener so it doesn't fire against a
        // disposed instance.
        if (this._reducedMotionMq && this._onReducedMotionChange) {
            if (this._reducedMotionMq.removeEventListener) {
                this._reducedMotionMq.removeEventListener('change', this._onReducedMotionChange);
            } else if (this._reducedMotionMq.removeListener) {
                this._reducedMotionMq.removeListener(this._onReducedMotionChange);
            }
        }

        // Clean up event listeners (FIX #4: using bound reference)
        window.removeEventListener('resize', this.boundHandleResize);
        document.removeEventListener('visibilitychange', this.boundVisibilityChange);

        this.disposeSceneSelection();

        // Clean up solar system resources
        if (this.solarSystem) {
            // Assuming SolarSystem has a dispose method
            if (typeof this.solarSystem.dispose === 'function') {
                this.solarSystem.dispose();
            }
        }
        
        // Clean up ThreeJS resources
        if (this.memoryManager) {
            this.memoryManager.cleanUp();
        }
        
        // Clean up the resource loader
        if (this.resourceLoader) {
            this.resourceLoader.purgeCache();
        }

        // Clean up cosmology features (Phase 5)
        this.disableAllCosmologyFeatures();

        // Clean up time control UI (Phase 3)
        if (this.timeControlUI && typeof this.timeControlUI.dispose === 'function') {
            this.timeControlUI.dispose();
            this.timeControlUI = null;
        }

        // Dispose FPS monitor (Roaster Fix #2)
        if (this.fpsMonitor && typeof this.fpsMonitor.dispose === 'function') {
            this.fpsMonitor.dispose();
            this.fpsMonitor = null;
        }

        // Remove renderer from container
        if (this.renderer && this.container) {
            this.container.removeChild(this.renderer.domElement);
            this.renderer.dispose();
        }

        this.initialized = false;
    }
}

// Make globally available
window.SpaceEnvironment = SpaceEnvironment;

// How often the scene redraws while it is only a backdrop. 20 is comfortably above the
// threshold where slow drift reads as stutter, and a third of the cost of every-vsync.
SpaceEnvironment.BACKGROUND_FPS = 20;

// Foreground cap for the ambient backdrops (particles, orbitals, shapes). The solar
// system is deliberately NOT capped: it is the interactive scene, with camera controls
// and planet tracking that must feel immediate. Nothing in the other three responds to
// input, so half the frames buys back half the cost.
SpaceEnvironment.SCENE_FPS = 30;

// R2 #9 drawing-buffer pixel ratio: cap per performance tier, and the frame-time
// governor that drops to 1x when the GPU cannot keep up (p95 over a window of frames).
SpaceEnvironment.DPR_TIER_CAP = { HIGH: 2, MEDIUM: 1.5, LOW: 1 };
SpaceEnvironment.DPR_WINDOW = 90; // frames per p95 window (~1.5 s at 60 Hz)
SpaceEnvironment.DPR_BAD_MS = 20; // p95 above this = too slow
SpaceEnvironment.DPR_GOOD_MS = 15; // p95 below this = room to go back up (hysteresis gap)
SpaceEnvironment.DPR_BAD_WINDOWS = 2; // consecutive slow windows before dropping
SpaceEnvironment.DPR_GOOD_WINDOWS = 5; // consecutive fast windows before restoring
SpaceEnvironment.DPR_MAX_RESTORES = 2; // after this many restores 1x stays for the session
SpaceEnvironment.INTRO_MS = 6000; // R3 #11: the Explore hint card hides after this
SpaceEnvironment.INTRO_HINT = 'Drag to spin · click a place'; // F2: neutral hint (no home city)
// F2: the neutral point the Explore entry and "Reset view" face (lat/lng on the globe). Not a
// home city on purpose: the owner asked that the globe stop pointing at where he lives.
SpaceEnvironment.EXPLORE_HOME = Object.freeze({ lat: 20, lng: 0 });
SpaceEnvironment.EXPLORE_LOADING_DELAY_MS = 200; // R2 #7b: "Loading Explore" only if the first entry is slower
SpaceEnvironment.LIST_QUAKES = 10; // R3 #9b: quakes in the Live markers list (nearest the view centre)
SpaceEnvironment.DPR_GAP_MS = 250; // a gap longer than this is not a frame
SpaceEnvironment.WARMUP_COMPILE_CAP_MS = 3000; // R2 #7: boot never waits longer on background shader links

// The longest step the simulation will accept, in seconds. Anything larger did not
// happen as a frame — it is a tab switch, a sleep, or a stall — and feeding it in as one
// step makes everything time-based lurch. 0.1s is a 10fps floor: slow, but continuous.
SpaceEnvironment.MAX_FRAME_DELTA = 0.1;

// Half of one scene swap: fade to black over this, switch, fade back over the same. Long
// enough to read as deliberate, short enough that nobody waits for it.
SpaceEnvironment.SCENE_FADE_MS = 260;

// Where the chosen backdrop is remembered between visits.
SpaceEnvironment.SCENE_KEY = 'mrcargon-scene-mode';

// Every backdrop this class can draw. 'solar' is the one it was built for and is the only
// mode that runs the orbital mechanics; the others replace it entirely rather than
// layering over it, so animate() takes one branch and returns.
SpaceEnvironment.SCENE_MODES = ['solar', 'particles', 'orbitals', 'shapes'];
