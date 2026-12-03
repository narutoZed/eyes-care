// Evaluate this expression in the loaded lake page in WKWebView/Safari and in
// Chromium, respectively. Save the returned script as 植被采样-苹果.js or 植被采样-铬.js.
// The raw RGBA values include meaningful alpha, so no premultiplied image round trip.
(async () => {
  const result = {};
  for (const key of ['stands', 'slopeCover']) {
    const asset = WangyuanAssets[key];
    const uri = asset.field || asset.atlas;
    const image = await World.img(uri);
    const stand = key === 'stands';
    const width = stand ? Math.ceil(image.width / 2) : 920;
    const height = stand ? Math.ceil(asset.rows / 2) * 2 : Math.round(width * asset.rows / image.width);
    const canvas = Nature.layer(width, height);
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (stand) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, image.width, asset.rows * (stand ? 2 : 1), 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const samples = stand ? pixels : Uint8Array.from({length:width * height}, (_, i) => pixels[4*i+1]);
    const stream = new Blob([samples]).stream().pipeThrough(new CompressionStream('gzip'));
    const blob = await new Response(stream).blob();
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uri));
    result[key] = [width,height,encoded,Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('')];
  }
  return 'WangyuanAssets.plantLookup='+JSON.stringify(result)+';\n';
})()
