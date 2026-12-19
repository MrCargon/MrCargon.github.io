// verify-planet-facts.cjs - the planet info card shows real science (astra roast P01).
// Run: node tests/verify-planet-facts.cjs
//
// getPlanetInfo() used to derive the card from render parameters (display radius,
// display distance, animation speed): Earth showed a 25,484 km diameter, 90 million km
// from the Sun and a 36,500-day year. This checks every body on the card against the
// NASA Planetary Fact Sheet (https://nssdc.gsfc.nasa.gov/planetary/factsheet/), and that
// changing the render parameters cannot move the facts.
//
// No THREE, no DOM: loadPlanetData() and getPlanetInfo() are plain data.

const path = require('path');
const fs = require('fs');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'simulation',
    'solarsystem', 'SolarSystem.js'), 'utf8');
const win = {};
const SolarSystem = new Function('window', src + '\nreturn SolarSystem;')(win);

let pass = 0, fail = 0;
function ok(cond, msg) {
    if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FAIL ' + msg); }
}
const num = s => Number(String(s).replace(/,/g, '').match(/[\d.]+/)[0]);

(async () => {
    const ss = Object.create(SolarSystem.prototype);
    await SolarSystem.prototype.loadPlanetData.call(ss);

    // name: [diameter km, mean distance 10^6 km, orbital period days] - NASA fact sheet
    const NASA = {
        Mercury: [4879, 57.9, 88.0],   Venus: [12104, 108.2, 224.7],
        Earth: [12756, 149.6, 365.2],  Mars: [6792, 228.0, 687.0],
        Jupiter: [142984, 778.5, 4331], Saturn: [120536, 1432.0, 10747],
        Uranus: [51118, 2867.0, 30589], Neptune: [49528, 4515.0, 59800]
    };
    const within = (a, b, tol) => Math.abs(a - b) / b <= tol;
    for (const [name, [d, mkm, days]] of Object.entries(NASA)) {
        const info = ss.getPlanetInfo(name);
        ok(info && within(num(info.diameter), d, 0.001), `${name} diameter ${info && info.diameter}`);
        ok(info && /million km/.test(info.distanceFromSun) && within(num(info.distanceFromSun), mkm, 0.001),
            `${name} distance ${info && info.distanceFromSun}`);
        // JPL sidereal periods vs the fact sheet's rounded ones: within 1 %. Long ones are
        // shown in years.
        const shown = info && (/years/.test(info.orbitalPeriod) ? num(info.orbitalPeriod) * 365.25 : num(info.orbitalPeriod));
        ok(info && within(shown, days, 0.01), `${name} period ${info && info.orbitalPeriod}`);
    }
    const sun = ss.getPlanetInfo('Sun');
    ok(within(num(sun.diameter), 1391400, 0.001), `Sun diameter ${sun.diameter}`);
    // Astra F09: the Sun matches in any case, like the planets (and like getPlanetByName).
    for (const n of ['sun', 'SUN', ' Sun ']) {
        const s = ss.getPlanetInfo(n);
        ok(!!s && s.name === sun.name && s.diameter === sun.diameter, `getPlanetInfo(${JSON.stringify(n)}) is the Sun`);
    }
    ok(ss.getPlanetInfo('earth') && ss.getPlanetInfo('earth').name === 'Earth', 'getPlanetInfo("earth") is Earth');
    ok(ss.getPlanetInfo('Pluto-not') === null && ss.getPlanetInfo('') === null && ss.getPlanetInfo(null) === null,
        'unknown, empty and null names give null (no throw)');

    // Control: the old bug. Scaling every render parameter must not change any fact.
    const before = JSON.stringify(Object.keys(NASA).map(n => ss.getPlanetInfo(n)));
    for (const p of ss.planetData.planets) { p.radius *= 3; p.distance *= 7; p.orbitSpeed *= 11; }
    const after = JSON.stringify(Object.keys(NASA).map(n => ss.getPlanetInfo(n)));
    ok(before === after, 'facts do not move when radius / distance / orbitSpeed change');

    // Positive control on the checker itself: the old derivation must FAIL it.
    const oldEarth = 2 * 12742;
    ok(!within(oldEarth, NASA.Earth[0], 0.001), 'checker rejects the old 25,484 km Earth');

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
})();
