// Refract studio: pick a sample or upload a photo, apply a style, save the PNG.
const SAMPLES = ["abertawe", "monet", "earthrise", "wave", "bluemarble", "forest", "city"];
const MAX_W = 800;

const $ = (id) => document.getElementById(id);
const canvas = $("out");
const ctx = canvas.getContext("2d");
let photo = null;
let token = 0;
const nets = {};

SAMPLES.forEach((s) => $("sample").add(new Option(s, s)));

function loadPhoto(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = url;
  });
}

async function getStyle(name) {
  if (!nets[name]) {
    const spec = await (await fetch(`weights/${name}.json`)).json();
    nets[name] = { spec, net: makeNet(spec) };
  }
  return nets[name];
}

function setStatus(text) {
  $("status").textContent = text;
  $("status").style.display = text ? "block" : "none";
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function apply() {
  if (!photo) return;
  const mine = ++token;
  setStatus("Rendering…");
  await tick();
  const t0 = performance.now();
  const scale = Math.min(1, MAX_W / photo.width);
  const w = Math.round(photo.width * scale), h = Math.round(photo.height * scale);
  canvas.width = w; canvas.height = h;
  ctx.drawImage(photo, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) src[i * 3 + c] = px.data[i * 4 + c] / 255;

  const { spec, net } = await getStyle($("style").value);
  // Blur was set in pixels at the training photo width; scale it to this image.
  const sigma = spec.blur * (w / spec.train_width);
  const blurred = blurRgb(src, w, h, sigma);

  const chunk = 20000;
  for (let i = 0; i < w * h; i += chunk) {
    for (let j = i; j < Math.min(i + chunk, w * h); j++) {
      const o = net.forward(blurred[j * 3], blurred[j * 3 + 1], blurred[j * 3 + 2]);
      px.data[j * 4] = o[0] * 255 + 0.5;
      px.data[j * 4 + 1] = o[1] * 255 + 0.5;
      px.data[j * 4 + 2] = o[2] * 255 + 0.5;
      px.data[j * 4 + 3] = 255;
    }
    if (mine !== token) return; // a newer apply started
    setStatus(`Rendering… ${Math.round((100 * i) / (w * h))}%`);
    await tick();
  }
  ctx.putImageData(px, 0, 0);
  const ms = performance.now() - t0;
  setStatus(`${ms.toFixed(1)} ms`);
}

async function pickSample() {
  photo = await loadPhoto(`samples/${$("sample").value}.jpg`);
  apply();
}

$("sample").addEventListener("change", pickSample);
$("style").addEventListener("change", apply);
$("apply").addEventListener("click", apply);
$("upload").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  photo = await loadPhoto(URL.createObjectURL(file));
  apply();
});
$("save").addEventListener("click", () => {
  const a = document.createElement("a");
  a.download = `refract-${$("style").value}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
});

pickSample();
