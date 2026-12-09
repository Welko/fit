// Save the render canvas at its full pixel size (an element screenshot would be at CSS size,
// scaled down by the browser), optionally scaled down by `ss` with ImageMagick (antialiasing).
const fs = require('fs'), { execFileSync } = require('child_process');
module.exports = async function capture(page, file, ss = 1) {
  const url = await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  if (ss > 1) execFileSync('convert', [file, '-resize', `${100 / ss}%`, file]);
};
