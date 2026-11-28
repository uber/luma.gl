# Two-Legged Landing Rig at 120 Hz

A 4 kg chassis drops 30 cm onto split decks with a 15 cm height difference. The upper foot strikes first. Once both feet are down, a commanded right strut extension brings the chassis level. The 3 kg and 5 kg payloads are rigidly carried 16 cm off center. Both lanes use the same resolved scenegraph attachments, box shapes, mass properties, drive gains, and friction. The ordered reference uses 64 iterations. The reduced lane couples both box feet and the chassis to the indexed world contacts and runs eight iterations for the surrounding world. The levelling command is a timed extension for the authored step height.

Start Vite with `yarn workspace luma.gl-examples-experimental-gpu-rigid-body-world start --host 127.0.0.1 --port 5346`, then open `landing-rig.html`. Choose **Drop rig**. The panel shows independent foot reactions in the collapsed view. Settings exposes drop height, payload mass, and lateral offset, along with chassis diagnostics and access to the GPU Graph.

```sh
node scripts/physics/benchmark-landing-rig.mjs http://127.0.0.1:5346/
node scripts/physics/benchmark-landing-rig.mjs http://127.0.0.1:5346/ --ordered
node scripts/physics/benchmark-landing-rig.mjs http://127.0.0.1:5346/ --heavy
node scripts/physics/benchmark-landing-rig.mjs http://127.0.0.1:5346/ --ordered --heavy
```

The benchmark runs 360 deterministic steps, with 352 timed samples. Timings include actuator updates, encoding, submission, and GPU completion. Timing excludes the first eight steps, compilation, rendering, and diagnostic reads. The script samples geometry every four steps and computes penetration from the lowest corner of each oriented foot box relative to its deck. Lateral displacement is measured from the initial foot centers to the settled centers. Recovery is the first sampled time after the transient from which tilt stays below 2° and chassis speed stays below 0.035 m/s. Both lanes gate penetration, recovery, final height and tilt, and foot displacement.

The browser regressions check two-foot support force against the total weight at both payloads. A separate zero-gravity fixture exercises a revolute drive on a rotating, translating chassis, checks total linear and angular momentum before and after the motor move, then verifies reset.
