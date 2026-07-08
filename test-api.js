const https = require('https');

const testUrls = [
  'https://focus-api.kontur.ru/api2/autocomplete?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&q=скб',
  'https://focus-api.kontur.ru/api2/search?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&q=газпром',
  'https://focus-api.kontur.ru/api2/ul?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&inn=6663003127',
  'https://focus-api.kontur.ru/api2/ul?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&ogrn=1026605606620',
  'https://focus-api.kontur.ru/api2/ip?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&ogrn=304390608400256',
  'https://focus-api.kontur.ru/api2/licences?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&ogrn=1026605606620',
  'https://focus-api.kontur.ru/api2/buhforms?key=DEMOa55bd0a6f71ad86baca826f31098337ddcaf&ogrn=1037739877295'
];

let completed = 0;

testUrls.forEach((url, index) => {
  https.get(url, (res) => {
    let data = '';
    res.on('data', (chunk) => data += chunk);
    res.on('end', () => {
      const endpoint = url.split('/api2/')[1].split('?')[0];
      console.log(`\n${'='.repeat(80)}`);
      console.log(`Test ${index + 1}: /api2/${endpoint}`);
      console.log(`${'='.repeat(80)}`);
      console.log(`Status: ${res.statusCode} ${res.statusMessage}`);
      console.log(`Content-Type: ${res.headers['content-type']}`);
      console.log(`\nBody (first 300 chars):`);
      console.log(data.substring(0, 300));
      console.log(`\n`);
      
      completed++;
      if (completed === testUrls.length) {
        console.log('\n✅ All tests completed!');
      }
    });
  }).on('error', (e) => {
    console.error(`\nTest ${index + 1} ERROR: ${e.message}`);
    completed++;
  });
});
