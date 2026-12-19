// SolarSystem.js - Main class that orchestrates all solar system objects
class SolarSystem {
    constructor(environment, options = {}) {
        this.environment = environment;
        this.scene = environment.scene;
        
        // Parse options with defaults
        this.options = {
            progressiveLoading: options?.progressiveLoading || false,
            prioritizeCentralBodies: options?.prioritizeCentralBodies || false
        };
        
        this.objects = new Map();

        // Scene units per astronomical unit. This is the ONE number that ties the
        // simulation's geometry to reality: Earth's semiMajorAxis is 60 for 1.000 AU,
        // Mars 92 for 1.524, Jupiter 312 for 5.203, Neptune 1804 for 30.07 — all
        // consistent at 60. Belts and any future ring/orbit MUST be derived from this
        // rather than hand-typed, because hand-typed radii are exactly how the asteroid
        // belt ended up wrapped around Mars and the Kuiper belt ended up inside
        // Jupiter's orbit.
        this.animationEnabled = true;
        this.showOrbits = true;
        this.orbitLines = new THREE.Group();
        
        // Add orbit lines group to scene
        this.scene.add(this.orbitLines);
        
        // Load planet data
        this.planetData = null;
        
        // Use the environment's resource loader if available
        this.resourceLoader = environment.resourceLoader || new ResourceLoader();
    }
    
    async init() {
        try {
            // Load planet data
            await this.loadPlanetData();
            
            // Create sun
            await this.createSun();
            
            // Create planets
            await this.createPlanets();

            // Create dwarf planets
            await this.createDwarfPlanets();

            // Create asteroid belt
            await this.createAsteroidBelt();

            // Create Kuiper Belt
            this.createKuiperBelt();

            // Create cosmic dust (zodiacal light)
            await this.createCosmicDust();

            // Create habitable zone indicator
            this.createHabitableZone();
            
            // Create background stars
            this.createBackgroundStars();
            
            return true;
        } catch (error) {
            console.error('Failed to initialize Solar System:', error);
            return false;
        }
    }
    
    async loadPlanetData() {
        // This would normally load from a JSON file
        // For GitHub Pages compatibility, we'll inline the data
        // Planetary axial tilt values sourced from NASA Planetary Fact Sheet
        // https://nssdc.gsfc.nasa.gov/planetary/factsheet/
        // Values accurate as of 2025, angles in degrees from orbital plane
        this.planetData = {
            sun: {
                name: "Sun",
                diameterKm: 1391400, // NASA Sun Fact Sheet: volumetric mean radius 695,700 km
                radius: 20,
                texturePath: "src/assets/textures/sun/sun_map.jpg"
            },
            planets: [
                {
                    name: "Mercury",
                    radius: 1,
                    distance: 35,
                    rotationSpeed: 0.004,
                    rotationPeriodHours: 1407.6,   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.02,
                    axialTilt: 0.03,
                    orbitalPeriodDays: 87.969, // Phase 2: NASA JPL Horizons orbital period
                    texturePath: "src/assets/textures/planets/mercury/mercury_map.jpg",
                    bumpMapPath: "src/assets/textures/planets/mercury/mercury_bump.jpg",
                    description: "The smallest and innermost planet in the Solar System.",
                    // Real facts for the info card (P01). diameterKm = equatorial diameter,
                    // distanceFromSunMillionKm = mean distance (semi-major axis), both from the
                    // NASA Planetary Fact Sheet https://nssdc.gsfc.nasa.gov/planetary/factsheet/
                    // Never derive facts from radius / distance / orbitSpeed: those are display scale.
                    diameterKm: 4879,
                    distanceFromSunMillionKm: 57.9,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    // Source: https://ssd.jpl.nasa.gov/planets/approx_pos.html
                    orbitalElements: {
                        semiMajorAxis: 35, // a (scaled from 0.387 AU)
                        eccentricity: 0.2056, // e (NASA JPL Horizons)
                        perihelion: 27.8, // 35 * (1 - 0.2056)
                        aphelion: 42.2, // 35 * (1 + 0.2056)
                        argumentOfPeriapsis: 29.1, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 77.45779628, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 252.2503235 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Mercury]
                    }
                },
                {
                    name: "Venus",
                    radius: 1.8,
                    distance: 45,
                    rotationSpeed: 0.002,
                    rotationPeriodHours: -5832.6,   // retrograde   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.015,
                    axialTilt: 177.4,
                    orbitalPeriodDays: 224.701, // Phase 2: NASA JPL Horizons orbital period
                    texturePath: "src/assets/textures/planets/venus/venus_map.jpg",
                    bumpMapPath: "src/assets/textures/planets/venus/venus_bump.jpg",
                    cloudsPath: "src/assets/textures/planets/venus/venus_clouds.jpg",
                    description: "The second planet from the Sun with a thick toxic atmosphere.",
                    diameterKm: 12104,
                    distanceFromSunMillionKm: 108.2,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 45, // a (scaled from 0.723 AU)
                        eccentricity: 0.0068, // e (NASA JPL Horizons)
                        perihelion: 44.7, // 45 * (1 - 0.0068)
                        aphelion: 45.3, // 45 * (1 + 0.0068)
                        argumentOfPeriapsis: 54.9, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 131.60246718, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 181.9790995 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Venus]
                    }
                },
                {
                    name: "Earth",
                    radius: 2,
                    distance: 60,
                    rotationSpeed: 0.131, // Fallback: 48-second rotation (2π/48 ≈ 0.131 rad/s)
                    rotationPeriodHours: 23.9344695944, // NASA: Earth's sidereal day (enables time-sync)
                    orbitSpeed: 0.01,
                    axialTilt: 23.4,
                    orbitalPeriodDays: 365.25636, // Phase 2: NASA JPL Horizons orbital period (includes leap years)
                    texturePath: "src/assets/textures/planets/earth/earth_day.jpg",
                    // Explore only. NASA Blue Marble Next Generation, the 2004 monthly
                    // composites: 5400x2700 scaled to 4096x2048 and graded to sit close to
                    // earth_day.jpg. {MM} = the sim clock's UTC month (Earth.dayMapPathFor);
                    // only that one month is fetched.
                    dayHighResPath: "src/assets/textures/planets/earth/earth_day_4k_{MM}.jpg",
                    nightLightsPath: "src/assets/textures/planets/earth/earth_night.jpg",
                    bumpMapPath: "src/assets/textures/planets/earth/earth_bump.jpg", // day-side relief for the custom Earth shader (derivative-bump path)
                    cloudsPath: "src/assets/textures/planets/earth/earth_clouds.jpg",
                    specularMapPath: "src/assets/textures/planets/earth/earth_specular.jpg",
                    description: "Our home planet, the only known celestial body to harbor life.",
                    diameterKm: 12756,
                    distanceFromSunMillionKm: 149.6,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 60, // a (scaled from 1.000 AU)
                        eccentricity: 0.0167, // e (NASA JPL Horizons)
                        perihelion: 59.0, // 60 * (1 - 0.0167)
                        aphelion: 61.0, // 60 * (1 + 0.0167)
                        argumentOfPeriapsis: 288.1, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 102.93768193, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 100.46457166 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Earth]
                    }
                },
                {
                    name: "Mars",
                    radius: 1.5,
                    distance: 92,
                    rotationSpeed: 0.008,
                    rotationPeriodHours: 24.6229,   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.008,
                    axialTilt: 25.2,
                    orbitalPeriodDays: 686.980, // Phase 2: NASA JPL Horizons orbital period
                    texturePath: "src/assets/textures/planets/mars/mars_map.jpg",
                    description: "The Red Planet, known for its iron oxide surface.",
                    diameterKm: 6792,
                    distanceFromSunMillionKm: 228.0,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 92, // a (scaled from 1.524 AU)
                        eccentricity: 0.0934, // e (NASA JPL Horizons)
                        perihelion: 83.4, // 92 * (1 - 0.0934)
                        aphelion: 100.6, // 92 * (1 + 0.0934)
                        argumentOfPeriapsis: 286.5, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: -23.94362959, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: -4.55343205 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Mars]
                    }
                },
                {
                    name: "Jupiter",
                    radius: 5,
                    distance: 312,
                    rotationSpeed: 0.02,
                    rotationPeriodHours: 9.925,   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.005,
                    axialTilt: 3.1,
                    orbitalPeriodDays: 4332.589, // Phase 2: NASA JPL Horizons orbital period (~11.86 years)
                    texturePath: "src/assets/textures/planets/jupiter/jupiter_map.jpg",
                    description: "The largest planet in our Solar System, a gas giant.",
                    diameterKm: 142984,
                    distanceFromSunMillionKm: 778.5,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 312, // a (scaled from 5.203 AU)
                        eccentricity: 0.0489, // e (NASA JPL Horizons)
                        perihelion: 297.0, // 312 * (1 - 0.0489)
                        aphelion: 327.0, // 312 * (1 + 0.0489)
                        argumentOfPeriapsis: 273.9, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 14.72847983, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 34.39644051 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Jupiter]
                    }
                },
                {
                    name: "Saturn",
                    radius: 4.5,
                    distance: 572,
                    rotationSpeed: 0.018,
                    rotationPeriodHours: 10.656,   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.003,
                    axialTilt: 26.7,
                    orbitalPeriodDays: 10759.22, // Phase 2: NASA JPL Horizons orbital period (~29.46 years)
                    texturePath: "src/assets/textures/planets/saturn/saturn_map.jpg",
                    ringsPath: "src/assets/textures/planets/saturn/saturn_rings.jpg",
                    ringsColorPath: "src/assets/textures/planets/saturn/saturn_rings_color.jpg",
                    description: "Known for its prominent ring system composed of ice and rock particles.",
                    diameterKm: 120536,
                    distanceFromSunMillionKm: 1432.0,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 572, // a (scaled from 9.537 AU)
                        eccentricity: 0.0565, // e (NASA JPL Horizons)
                        perihelion: 540.0, // 572 * (1 - 0.0565)
                        aphelion: 604.0, // 572 * (1 + 0.0565)
                        argumentOfPeriapsis: 339.4, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 92.59887831, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 49.95424423 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Saturn]
                    }
                },
                {
                    name: "Uranus",
                    radius: 3.5,
                    distance: 1151,
                    rotationSpeed: 0.012,
                    rotationPeriodHours: -17.24,   // retrograde (98 deg axial tilt)   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.002,
                    axialTilt: 97.8,
                    orbitalPeriodDays: 30688.5, // Phase 2: NASA JPL Horizons orbital period (~84.02 years)
                    texturePath: "src/assets/textures/planets/uranus/uranus_map.jpg",
                    ringsPath: "src/assets/textures/planets/uranus/uranus_rings.jpg",
                    ringsColorPath: "src/assets/textures/planets/uranus/uranus_rings_color.jpg",
                    description: "An ice giant with a tilted rotation axis of 97.8 degrees.",
                    diameterKm: 51118,
                    distanceFromSunMillionKm: 2867.0,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 1151, // a (scaled from 19.191 AU)
                        eccentricity: 0.0473, // e (NASA JPL Horizons)
                        perihelion: 1096.6, // 1151 * (1 - 0.0473)
                        aphelion: 1205.4, // 1151 * (1 + 0.0473)
                        argumentOfPeriapsis: 96.7, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 170.9542763, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: 313.23810451 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Uranus]
                    }
                },
                {
                    name: "Neptune",
                    radius: 3.5,
                    distance: 1804,
                    rotationSpeed: 0.014,
                    rotationPeriodHours: 16.11,   // NASA sidereal day - enables time-sync spin
                    orbitSpeed: 0.001,
                    axialTilt: 28.3,
                    orbitalPeriodDays: 60182, // Phase 2: NASA JPL Horizons orbital period (~164.8 years)
                    texturePath: "src/assets/textures/planets/neptune/neptune_map.jpg",
                    description: "The windiest planet in our Solar System, with winds up to 2,100 km/h.",
                    diameterKm: 49528,
                    distanceFromSunMillionKm: 4515.0,
                    // NASA JPL Horizons orbital elements (Epoch J2000.0)
                    orbitalElements: {
                        semiMajorAxis: 1804, // a (scaled from 30.069 AU)
                        eccentricity: 0.0086, // e (NASA JPL Horizons)
                        perihelion: 1789.5, // 1804 * (1 - 0.0086)
                        aphelion: 1818.5, // 1804 * (1 + 0.0086)
                        argumentOfPeriapsis: 273.2, // ω, argument of perihelion (degrees; informational, NOT the orientation)
                        longitudeOfPerihelion: 44.96476227, // ϖ = Ω + ω (degrees), Standish J2000 - orients the ellipse
                        meanLongitudeAtEpoch: -55.12002969 // L0 at J2000 (degrees); mean anomaly M0 = L0 - ϖ  [Neptune]
                    }
                }
            ]
        };
    }
    
    async createSun() {
        const sun = new Sun(this.scene, this.resourceLoader, this.planetData.sun);

        // NASA Rule 7: Check initialization return value
        const initSuccess = await sun.init();

        if (!initSuccess) {
            console.warn('SolarSystem: Sun initialization failed, using fallback rendering');
            // Sun class should handle fallback internally
            // Still add to scene - will render with basic material
        }

        this.objects.set('sun', sun);
    }
    
    async createPlanets() {
        const pending = [];
        for (const planetData of this.planetData.planets) {
            // Create planet instance based on its name
            let planet;

            switch (planetData.name) {
                case 'Mercury':
                    planet = new Mercury(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Venus':
                    planet = new Venus(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Earth':
                    planet = new Earth(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Mars':
                    planet = new Mars(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Jupiter':
                    planet = new Jupiter(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Saturn':
                    planet = new Saturn(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Uranus':
                    planet = new Uranus(this.scene, this.resourceLoader, planetData);
                    break;
                case 'Neptune':
                    planet = new Neptune(this.scene, this.resourceLoader, planetData);
                    break;
                default:
                    planet = new Planet(this.scene, this.resourceLoader, planetData);
            }

            pending.push({ planet, planetData });
        }

        // PARALLEL init. This used to `await planet.init()` INSIDE the loop, so all
        // eight planets fetched their textures strictly one after another — each one a
        // full network round trip before the next even started. Measured on the live
        // site, the "Loading planet textures" phase was 4501ms of a 5177ms load, i.e.
        // 87% of everything the visitor waits for. The browser will happily run ~6
        // connections at once; serialising them threw that away.
        //
        // Promise.all preserves array order, and allSettled semantics are emulated by
        // init() already being fail-soft (it returns false rather than throwing), so a
        // single missing texture cannot reject the whole solar system.
        const results = await Promise.all(pending.map(e => e.planet.init()));

        // Registration and orbit lines stay in declaration order, so scene ordering and
        // this.objects iteration order are unchanged from the serial version.
        for (let i = 0; i < pending.length; i++) {          // Rule 2: bounded
            const { planet, planetData } = pending[i];
            if (!results[i]) {
                console.warn(`SolarSystem: ${planetData.name} initialization failed, using fallback rendering`);
                // Planet base class handles fallback internally; still added to scene.
            }
            this.objects.set(planetData.name.toLowerCase(), planet);
            this.createOrbitLine(planetData);
        }
    }

    async createDwarfPlanets() {
        // NASA Rule 5: Assert critical state
        console.assert(this.scene !== null && this.scene !== undefined, 'SolarSystem.createDwarfPlanets: scene required');
        console.assert(this.resourceLoader !== null && this.resourceLoader !== undefined, 'SolarSystem.createDwarfPlanets: resourceLoader required');

        // Create 5 dwarf planets using factory methods from DwarfPlanet class
        const dwarfPlanets = [
            DwarfPlanet.createPluto(this.scene, this.resourceLoader),
            DwarfPlanet.createCeres(this.scene, this.resourceLoader),
            DwarfPlanet.createEris(this.scene, this.resourceLoader),
            DwarfPlanet.createHaumea(this.scene, this.resourceLoader),
            DwarfPlanet.createMakemake(this.scene, this.resourceLoader)
        ];

        // Initialize in PARALLEL for the same reason as createPlanets: awaiting each
        // init() inside the loop made five more bodies fetch their textures strictly
        // one after another, on top of the eight planets already doing so.
        // NASA Rule 7: Check all return values
        const dwarfResults = await Promise.all(dwarfPlanets.map(d => d.init()));

        for (let i = 0; i < dwarfPlanets.length; i++) {      // Rule 2: bounded
            const dwarfPlanet = dwarfPlanets[i];
            const initSuccess = dwarfResults[i];

            // NASA Rule 7: Handle initialization failure with fallback
            if (!initSuccess) {
                console.warn(`SolarSystem: ${dwarfPlanet.data.name} texture failed, using fallback color 0x${dwarfPlanet.data.fallbackColor.toString(16)}`);
                const fallbackSuccess = await dwarfPlanet.createFallbackTexture(dwarfPlanet.data.fallbackColor);

                if (!fallbackSuccess) {
                    console.error(`SolarSystem: ${dwarfPlanet.data.name} fallback also failed, skipping planet`);
                    continue;
                }
            }

            this.objects.set(dwarfPlanet.data.name.toLowerCase(), dwarfPlanet);

            // Create orbit visualization (includes orbital inclination)
            this.createOrbitLine(dwarfPlanet.data);
        }

        console.log('SolarSystem: Created 5 dwarf planets with orbital inclination');
    }

    createOrbitLine(planetData) {
        const segments = 128;
        const orbitGeometry = new THREE.BufferGeometry();
        const positions = new Float32Array((segments + 1) * 3);

        // Check if elliptical orbits enabled
        if (planetData.orbitalElements) {
            const { semiMajorAxis, eccentricity, argumentOfPeriapsis, longitudeOfPerihelion } = planetData.orbitalElements;

            // Same convention as Planet.updatePosition, or the line and the planet part
            // ways: with longitudeOfPerihelion (the eight planets) the ellipse is turned by
            // ϖ and runs counter-clockwise seen from +y (ecliptic longitude 90 = -z).
            // Without it (dwarf planets, own solver in DwarfPlanet.js) the old layout stays.
            const prograde = typeof longitudeOfPerihelion === 'number';
            const zSign = prograde ? -1 : 1;
            const omega = THREE.MathUtils.degToRad(prograde ? longitudeOfPerihelion : (argumentOfPeriapsis || 0));
            const cosOmega = Math.cos(omega);
            const sinOmega = Math.sin(omega);

            // Precompute sqrt(1 - e²) for performance
            const sqrtFactor = Math.sqrt(1 - (eccentricity * eccentricity));

            // Generate ellipse points using eccentric anomaly
            for (let i = 0; i <= segments; i++) {
                const E = (i / segments) * Math.PI * 2; // Eccentric anomaly
                const cosE = Math.cos(E);
                const sinE = Math.sin(E);

                // Position in orbital plane (before rotation)
                const xOrbital = semiMajorAxis * (cosE - eccentricity);
                const zOrbital = semiMajorAxis * sqrtFactor * sinE;

                // Apply argument of periapsis rotation
                const x = (xOrbital * cosOmega) - (zOrbital * sinOmega);
                const z = zSign * ((xOrbital * sinOmega) + (zOrbital * cosOmega));

                positions[i * 3] = x;
                positions[(i * 3) + 1] = 0;
                positions[(i * 3) + 2] = z;
            }
        } else {
            // Fallback: circular orbit (existing code for backward compatibility)
            const distance = planetData.distance;
            for (let i = 0; i <= segments; i++) {
                const angle = (i / segments) * Math.PI * 2;
                positions[i * 3] = Math.cos(angle) * distance;
                positions[(i * 3) + 1] = 0;
                positions[(i * 3) + 2] = Math.sin(angle) * distance;
            }
        }

        orbitGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const orbitMaterial = new THREE.LineBasicMaterial({
            color: 0x444444,
            transparent: true,
            opacity: 0.3,
            blending: THREE.AdditiveBlending
        });

        const orbit = new THREE.LineLoop(orbitGeometry, orbitMaterial);
        this.orbitLines.add(orbit);
    }
    
    async createAsteroidBelt() {
        // Derived from AU, never hand-tuned. The scene runs at UNITS_PER_AU (Earth's
        // semiMajorAxis is 60 for 1.000 AU, Mars 92 for 1.524, Neptune 1804 for 30.07).
        //
        // This was `new AsteroidBelt(this.scene, 85, 95, 1000)` — a belt spanning
        // 1.42 to 1.58 AU. Mars orbits at 92 units = 1.53 AU, i.e. the planet sat in
        // the MIDDLE of the asteroid belt. The real main belt is 2.1-3.3 AU, safely
        // outside Mars. Deriving the radii from AU means this cannot silently drift
        // out of agreement with the planet data again.
        const asteroidBelt = new AsteroidBelt(
            this.scene,
            SolarSystem.AU * 2.1,    // inner edge of the main belt
            SolarSystem.AU * 3.3,    // outer edge (Kirkwood gaps aside)
            1000
        );

        // NASA Rule 7: Check initialization return value
        const initSuccess = await asteroidBelt.init();

        if (!initSuccess) {
            console.warn('SolarSystem: AsteroidBelt initialization failed, using fallback rendering');
            // AsteroidBelt class should handle fallback internally
            // Still add to scene - will render with reduced particles
        }

        this.objects.set('asteroidBelt', asteroidBelt);
    }

    createKuiperBelt() {
        // Kuiper Belt: 30-50 AU, i.e. starting at Neptune's orbit and extending out.
        //
        // Was hard-coded 240-380 units on the stated assumption that Neptune sits at
        // 210 units. Neptune's semiMajorAxis is 1804. So the "Kuiper belt" was being
        // drawn at 4-6.3 AU — in between Jupiter (312) and Saturn (572), nowhere near
        // where it belongs. Derived from AU now, same as the asteroid belt.
        const kuiperBelt = new KuiperBelt(
            this.scene,
            SolarSystem.AU * 30,   // inner edge, at Neptune's orbit
            SolarSystem.AU * 50,   // outer edge of the classical belt
            1500 // Particle count (reduced from 2000 for performance safety)
        );
        this.objects.set('kuiperBelt', kuiperBelt);
    }

    async createCosmicDust() {
        // Cosmic Dust (Zodiacal Light): Interplanetary dust disk
        // Radial range: 50-400 units (Mars to Jupiter region, ~1.5-5 AU scaled)
        // Density: Power law r^(-1.5) - more dust near Sun
        // Vertical: Gaussian distribution, scale height ~7 units (thin disk)
        // Particle count: Performance-tiered (HIGH: 3000, MEDIUM: 1500, LOW: 750)
        const cosmicDust = new CosmicDust(this.scene, this.resourceLoader);

        // NASA Rule 7: Check initialization return value
        const initSuccess = await cosmicDust.init();

        if (!initSuccess) {
            console.warn('SolarSystem: CosmicDust initialization failed, using fallback rendering');
            // CosmicDust class should handle fallback internally
            // Still add to scene - will render with reduced particles or simpler shader
        }

        this.objects.set('cosmicDust', cosmicDust);
    }

    createHabitableZone() {
        const habitableZone = new HabitableZone(this.scene, 58, 68);
        habitableZone.init();
        this.objects.set('habitableZone', habitableZone);
    }
    
    createBackgroundStars() {
        const galaxy = new Galaxy(this.scene, 5000);
        galaxy.init();
        this.objects.set('galaxy', galaxy);
    }
    
    update(deltaTime, j2000Days = null) {
        if (!this.animationEnabled) return;

        // Phase 2: Pass time to all celestial objects
        // NASA Rule 7: j2000Days is optional (null = fallback to animation mode)
        for (const object of this.objects.values()) {
            if (object.update) {
                object.update(deltaTime, j2000Days);
            }
        }
    }
    
    toggleAnimation() {
        this.animationEnabled = !this.animationEnabled;
        return this.animationEnabled;
    }
    
    toggleOrbits() {
        this.showOrbits = !this.showOrbits;
        this.orbitLines.visible = this.showOrbits;
        return this.showOrbits;
    }
    
    /**
     * Facts for the planet info card (astra roast P01). Every number comes from the real
     * constants stored with each body (diameterKm, distanceFromSunMillionKm,
     * orbitalPeriodDays), never from the render parameters: radius, distance and
     * orbitSpeed are display scale and animation speed, which is how Earth used to show
     * a 25,484 km diameter, 90 million km from the Sun and a 36,500-day year.
     */
    getPlanetInfo(planetName) {
        const fmt = (n, digits = 0) => Number(n).toLocaleString('en-US', {
            minimumFractionDigits: digits, maximumFractionDigits: digits
        });
        // One normalised key for the Sun and the planets alike (Astra F09: 'sun' used to
        // miss here while getPlanetByName('sun') found it).
        const key = SolarSystem.normName(planetName);
        if (!key) return null;
        if (key === 'sun') {
            return {
                name: this.planetData.sun.name,
                description: "The star at the center of our Solar System.",
                diameter: `${fmt(this.planetData.sun.diameterKm)} km`,
                distanceFromSun: "0 km",
                orbitalPeriod: "N/A"
            };
        }

        const planet = this.planetData.planets.find(p => SolarSystem.normName(p.name) === key);

        if (!planet) return null;

        const na = 'N/A';
        const mkm = planet.distanceFromSunMillionKm;
        const days = planet.orbitalPeriodDays;
        // Short strings: the card has three narrow columns on desktop.
        let orbitalPeriod = na;
        if (days > 0) {
            orbitalPeriod = days < 1000
                ? `${fmt(days, days < 400 ? 2 : 0)} days`
                : `${fmt(days / 365.25, 1)} years`;
        }
        return {
            name: planet.name,
            description: planet.description,
            diameter: planet.diameterKm > 0 ? `${fmt(planet.diameterKm)} km` : na,
            distanceFromSun: mkm > 0 ? `${fmt(mkm, mkm < 1000 ? 1 : 0)} million km` : na,
            orbitalPeriod
        };
    }
    
    /** Lookup key for a body name: trimmed, lower case; '' for anything not a string. */
    static normName(name) {
        return typeof name === 'string' ? name.trim().toLowerCase() : '';
    }

    getPlanetByName(planetName) {
        return this.objects.get(SolarSystem.normName(planetName));
    }

    focusOnPlanet(planetName) {
        const key = SolarSystem.normName(planetName);
        const isSun = key === 'sun';
        const planetObj = this.objects.get(key);
        if (!planetObj || !planetObj.getMesh) return null;
        
        const mesh = planetObj.getMesh();
        const position = mesh.position.clone();
        
        // Get planet radius (if available) or use default values
        let planetRadius = 1;
        if (isSun) {
            planetRadius = 20;
        } else if (planetObj.data && planetObj.data.radius) {
            planetRadius = planetObj.data.radius;
        }
        
        // Calculate appropriate camera distance based on planet size
        let viewDistance = planetRadius * 5;
        
        // Sun needs a special distance since it's much larger
        if (isSun) {
            viewDistance = planetRadius * 4;
        }
        
        // Ensure minimum viewing distance
        viewDistance = Math.max(viewDistance, 5);
        
        // Position camera at an angle to see the planet better
        const cameraOffset = new THREE.Vector3(
            viewDistance * 0.866, // sin(30 degrees)
            viewDistance * 0.5, // cos(30 degrees)
            viewDistance * 0.866 // sin(30 degrees)
        );
        
        const cameraPosition = position.clone().add(cameraOffset);
        
        return {
            position: cameraPosition,
            lookAt: position
        };
    }
    
    dispose() {
        // Dispose all objects
        for (const object of this.objects.values()) {
            if (object.dispose) {
                object.dispose();
            }
        }
        
        // Clear orbit lines
        if (this.orbitLines) {
            this.scene.remove(this.orbitLines);
            for (const child of this.orbitLines.children) {
                if (child.geometry) child.geometry.dispose();
                if (child.material) child.material.dispose();
            }
            this.orbitLines.clear();
        }
        
        // Clear objects map
        this.objects.clear();
    }
}

// Make globally available
window.SolarSystem = SolarSystem;

// Scene units per astronomical unit — see the note in the constructor.
SolarSystem.AU = 60;
