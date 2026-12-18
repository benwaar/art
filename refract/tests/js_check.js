// Prints net outputs and a blur result as JSON for tests/test_studio_js.py.
const fs = require("fs");
const { makeNet, blurRgb } = require("../studio/net.js");
const [, , weightsPath, pointsJson] = process.argv;
const net = makeNet(JSON.parse(fs.readFileSync(weightsPath, "utf8")));
const pts = JSON.parse(pointsJson);
const out = pts.map(([r, g, b]) => net.forward(r, g, b));
// 5x4 image blur
const w = 5, h = 4;
const img = new Float32Array(w * h * 3).map((_, i) => ((i * 37) % 11) / 10);
const blurred = Array.from(blurRgb(img, w, h, 1.5));
console.log(JSON.stringify({ out, img: Array.from(img), blurred }));
