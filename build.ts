import { minify } from "html-minifier-terser";
import { join, basename } from "path";
import { watch } from "fs";

const ROOT_DIR = import.meta.dir;
const FRONTEND_DIR = join(ROOT_DIR, "src/frontend");
const OUTPUT_DIR = join(ROOT_DIR, "src/main/resources/static");

// Entry points configuration
const HTML_ENTRIES = [
  { name: "index", path: join(FRONTEND_DIR, "html/index.html") },
  { name: "spot", path: join(FRONTEND_DIR, "html/spot.html") },
  { name: "status", path: join(FRONTEND_DIR, "html/status.html") },
  { name: "sources", path: join(FRONTEND_DIR, "html/sources.html") },
  { name: "mcp", path: join(FRONTEND_DIR, "html/mcp.html") },
  { name: "cli", path: join(FRONTEND_DIR, "html/cli.html") },
  { name: "articles", path: join(FRONTEND_DIR, "html/articles.html") },
  { name: "privacy", path: join(FRONTEND_DIR, "html/privacy.html") },
  { name: "metrics", path: join(FRONTEND_DIR, "html/metrics.html") },
  { name: "embed", path: join(FRONTEND_DIR, "html/embed.html") },
  { name: "tv", path: join(FRONTEND_DIR, "html/tv.html") },
];

// Static assets to copy
const STATIC_ASSETS = [
  // the root copy stays for absolute URLs referenced outside the app (og:image, social cards)
  { src: "assets/logo.png", dest: "logo.png" },
  { src: "assets/logo-light.png", dest: "logo-light.png" },
  { src: "assets/favicon.png", dest: "favicon.png" },
  { src: "assets/app-icon.png", dest: "app-icon.png" },
  { src: "assets/ai.txt", dest: "ai.txt" },
  { src: "assets/llms.txt", dest: "llms.txt" },
  { src: "assets/robots.txt", dest: "robots.txt" },
  // Digital Asset Links for the Android app's verified App Links (fingerprints from Play Console → Deep links)
  { src: "assets/assetlinks.json", dest: ".well-known/assetlinks.json" },
  // CLI installer behind `curl -fsSL https://varun.surf/cli/install.sh | sh` - copied as is, the URL must stay fixed
  { src: "assets/cli/install.sh", dest: "cli/install.sh" },
  // sitemap.xml is served dynamically by SeoController (covers all spot/country pages)
];

// Images referenced from HTML that get a content-hashed copy under /assets,
// so an updated image reaches users without waiting for the CDN cache to expire
const HASHED_IMAGES = [
  { src: "assets/logo.png", name: "logo", ext: "png", reference: "/logo.png" },
];

// HTML minification options (matching Vite config)
const HTML_MINIFY_OPTIONS = {
  collapseWhitespace: true,
  removeComments: true,
  minifyCSS: true,
  minifyJS: true,
  collapseBooleanAttributes: true,
  removeAttributeQuotes: true,
  removeRedundantAttributes: true,
  removeScriptTypeAttributes: true,
  removeStyleLinkTypeAttributes: true,
  useShortDoctype: true,
};

async function cleanOutputDir(): Promise<void> {
  console.log("Cleaning output directory...");
  try {
    const files = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: OUTPUT_DIR, absolute: true }));
    for (const file of files) {
      await Bun.file(file).delete();
    }
  } catch {
    // Directory might not exist
  }
  await Bun.write(join(OUTPUT_DIR, ".gitkeep"), "");
}

async function bundleJavaScript(): Promise<Map<string, string>> {
  console.log("Bundling JavaScript...");

  // Find all JS entry points
  const jsEntries = [
    join(FRONTEND_DIR, "js/page/index.js"),
    join(FRONTEND_DIR, "js/page/spot.js"),
    join(FRONTEND_DIR, "js/page/status.js"),
    join(FRONTEND_DIR, "js/page/sources.js"),
    join(FRONTEND_DIR, "js/page/mcp.js"),
    join(FRONTEND_DIR, "js/page/cli.js"),
    join(FRONTEND_DIR, "js/page/articles.js"),
    join(FRONTEND_DIR, "js/page/privacy.js"),
    join(FRONTEND_DIR, "js/page/metrics.js"),
    join(FRONTEND_DIR, "js/page/embed.js"),
    join(FRONTEND_DIR, "js/page/tv.js"),
  ];

  const results = new Map<string, string>();

  for (const entry of jsEntries) {
    const entryName = basename(entry, ".js");

    const result = await Bun.build({
      entrypoints: [entry],
      outdir: join(OUTPUT_DIR, "assets"),
      // Dynamically imported modules (the translations of the less common
      // languages) become files of their own, fetched only when needed
      splitting: true,
      naming: { entry: `${entryName}.[hash].js`, chunk: "[name].[hash].js" },
      minify: true,
      sourcemap: "none",
      target: "browser",
    });

    if (!result.success) {
      console.error(`Failed to bundle ${entry}:`);
      for (const log of result.logs) {
        console.error(log);
      }
      throw new Error(`Bundle failed for ${entry}`);
    }

    // Get the output file name
    for (const output of result.outputs) {
      if (output.kind !== "entry-point") continue;
      const outputName = basename(output.path);
      results.set(entryName, `/assets/${outputName}`);
      console.log(`  ${entryName}.js -> assets/${outputName}`);
    }
  }

  return results;
}

async function bundleCSS(): Promise<Map<string, string>> {
  console.log("Bundling CSS...");

  const cssFiles = [
    { src: join(FRONTEND_DIR, "css/styles.css"), name: "styles" },
    { src: join(FRONTEND_DIR, "css/tv.css"), name: "tv" },
  ];

  const results = new Map<string, string>();

  for (const { src, name } of cssFiles) {
    const file = Bun.file(src);
    if (!(await file.exists())) {
      console.log(`  Skipping ${name}.css (not found)`);
      continue;
    }

    const content = await file.text();

    // Generate hash for cache busting
    const hasher = new Bun.CryptoHasher("md5");
    hasher.update(content);
    const hash = hasher.digest("hex").slice(0, 8);

    const outputName = `${name}.${hash}.css`;
    const outputPath = join(OUTPUT_DIR, "assets", outputName);

    // Minify CSS using simple regex-based minification
    const minifiedCSS = content
      .replace(/\/\*[\s\S]*?\*\//g, "") // Remove comments
      .replace(/\s+/g, " ") // Collapse whitespace
      // Remove spaces around selectors. "+" is deliberately left out: calc()
      // requires whitespace around it, so stripping it silently breaks
      // calc(a + b) declarations (and nth-child(2n + 1) selectors).
      // The space before ":" stays too: it is what tells ".a :is(.b)" (a
      // descendant) from ".a:is(.b)" (the element itself).
      .replace(/\s*([{};,>~])\s*/g, "$1")
      .replace(/:\s+/g, ":")
      .replace(/;}/g, "}") // Remove last semicolon
      .trim();

    await Bun.write(outputPath, minifiedCSS);
    results.set(name, `/assets/${outputName}`);
    console.log(`  ${name}.css -> assets/${outputName}`);
  }

  return results;
}

async function hashImages(): Promise<Map<string, string>> {
  console.log("Hashing images...");

  const results = new Map<string, string>();

  for (const { src, name, ext, reference } of HASHED_IMAGES) {
    const file = Bun.file(join(FRONTEND_DIR, src));
    if (!(await file.exists())) {
      console.log(`  Skipping ${src} (not found)`);
      continue;
    }

    const content = await file.arrayBuffer();

    const hasher = new Bun.CryptoHasher("md5");
    hasher.update(content);
    const hash = hasher.digest("hex").slice(0, 8);

    const outputName = `${name}.${hash}.${ext}`;
    await Bun.write(join(OUTPUT_DIR, "assets", outputName), content);
    results.set(reference, `/assets/${outputName}`);
    console.log(`  ${src} -> assets/${outputName}`);
  }

  return results;
}

async function processHTML(
  jsMap: Map<string, string>,
  cssMap: Map<string, string>,
  imageMap: Map<string, string>
): Promise<void> {
  console.log("Processing HTML files...");

  for (const { name, path } of HTML_ENTRIES) {
    const file = Bun.file(path);
    if (!(await file.exists())) {
      console.log(`  Skipping ${name}.html (not found)`);
      continue;
    }

    let html = await file.text();

    // Replace CSS references
    html = html.replace(
      /href="\.\.\/css\/styles\.css"/g,
      `href="${cssMap.get("styles") || "/assets/styles.css"}"`
    );
    html = html.replace(
      /href="\.\.\/css\/tv\.css"/g,
      `href="${cssMap.get("tv") || "/assets/tv.css"}"`
    );

    // Replace JS references
    html = html.replace(
      /src="\.\.\/js\/page\/index\.js"/g,
      `src="${jsMap.get("index") || "/assets/index.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/spot\.js"/g,
      `src="${jsMap.get("spot") || "/assets/spot.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/status\.js"/g,
      `src="${jsMap.get("status") || "/assets/status.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/sources\.js"/g,
      `src="${jsMap.get("sources") || "/assets/sources.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/mcp\.js"/g,
      `src="${jsMap.get("mcp") || "/assets/mcp.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/cli\.js"/g,
      `src="${jsMap.get("cli") || "/assets/cli.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/articles\.js"/g,
      `src="${jsMap.get("articles") || "/assets/articles.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/privacy\.js"/g,
      `src="${jsMap.get("privacy") || "/assets/privacy.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/metrics\.js"/g,
      `src="${jsMap.get("metrics") || "/assets/metrics.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/embed\.js"/g,
      `src="${jsMap.get("embed") || "/assets/embed.js"}"`
    );
    html = html.replace(
      /src="\.\.\/js\/page\/tv\.js"/g,
      `src="${jsMap.get("tv") || "/assets/tv.js"}"`
    );

    // Replace image references with their content-hashed copies
    // (only in src attributes - absolute URLs in meta tags keep the stable /logo.png path)
    for (const [reference, hashedPath] of imageMap) {
      html = html.replaceAll(`src="${reference}"`, `src="${hashedPath}"`);
    }

    // Minify HTML
    const minifiedHtml = await minify(html, HTML_MINIFY_OPTIONS);

    // Make single-line (remove newlines between tags), leaving <pre> blocks
    // alone: their line breaks are content
    const singleLineHtml = minifiedHtml
      .split(/(<pre[\s>][\s\S]*?<\/pre>)/)
      .map((part, index) => (index % 2 === 1 ? part : part.replace(/>\s+</g, "><").replace(/\n/g, "")))
      .join("");

    // Write to output
    const outputPath = join(OUTPUT_DIR, `${name}.html`);
    await Bun.write(outputPath, singleLineHtml);
    console.log(`  ${name}.html`);
  }
}

async function copyStaticAssets(): Promise<void> {
  console.log("Copying static assets...");

  for (const { src, dest } of STATIC_ASSETS) {
    const srcPath = join(FRONTEND_DIR, src);
    const destPath = join(OUTPUT_DIR, dest);

    const file = Bun.file(srcPath);
    if (await file.exists()) {
      await Bun.write(destPath, file);
      console.log(`  ${src} -> ${dest}`);
    } else {
      console.log(`  Skipping ${src} (not found)`);
    }
  }

  // Spot photos (images/spots) and the pictures of the articles (images/articles)
  const imagesDir = join(FRONTEND_DIR, "images");
  const images = await Array.fromAsync(new Bun.Glob("**/*.{png,jpg,jpeg,webp,svg}").scan({ cwd: imagesDir }));
  for (const img of images) {
    await Bun.write(join(OUTPUT_DIR, "images", img), Bun.file(join(imagesDir, img)));
  }
  console.log(`  ${images.length} images -> images/`);
}

async function build(): Promise<void> {
  console.log("\n=== Building frontend with Bun ===\n");

  const startTime = performance.now();

  await cleanOutputDir();
  const jsMap = await bundleJavaScript();
  const cssMap = await bundleCSS();
  const imageMap = await hashImages();
  await processHTML(jsMap, cssMap, imageMap);
  await copyStaticAssets();

  // Remove .gitkeep
  try {
    await Bun.file(join(OUTPUT_DIR, ".gitkeep")).delete();
  } catch {
    // Ignore
  }

  const endTime = performance.now();
  console.log(`\n=== Build completed in ${(endTime - startTime).toFixed(0)}ms ===\n`);
}

async function dev(): Promise<void> {
  console.log("Starting development mode with watch...");
  await build();

  console.log("\nWatching for changes in src/frontend...");

  const watcher = watch(FRONTEND_DIR, { recursive: true }, (_event, filename) => {
    if (filename && !filename.includes("node_modules")) {
      console.log(`\nFile changed: ${filename}`);
      void build();
    }
  });

  process.on("SIGINT", () => {
    watcher.close();
    process.exit(0);
  });
}

// Main entry point
const command = process.argv[2];

if (command === "dev") {
  void dev();
} else {
  void build();
}