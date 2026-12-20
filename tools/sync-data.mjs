import fs from 'node:fs';
const data=JSON.parse(fs.readFileSync('data.json','utf8'));
fs.writeFileSync('data.js','window.PITANIE_DATA = '+JSON.stringify(data,null,2)+';\n');
console.log(`Синхронизировано ${data.places.length} мест. Теперь запустите npm test.`);
