const { KIT, WORK } = process.env,
  fs = require('fs');
fs.mkdirSync(WORK);
fs.cpSync(KIT + '/examples/story/assets', WORK + '/assets', { recursive: true });
const p = JSON.parse(fs.readFileSync(KIT + '/examples/story/project.json'));
p.id = 'fog-letter';
p.title = '雾夜来信';
p.graph.nodes[0].data.bodyText = '凌晨两点，失联三天的渡轮发出最后一次呼叫。你守着灯塔里仅剩的一点灯油。';
p.graph.nodes[1].data.bodyText = '一道暖光穿过浓雾，海面传来两声汽笛。';
p.graph.nodes[2].data.bodyText = '你没有开灯。潮声一阵阵漫过台阶。';
p.graph.edges[2].target = 'E';
p.graph.edges[3].target = 'D';
p.graph.edges[2].id = 'east';
p.graph.edges[3].id = 'west';
p.notes = { author: '灯塔值班室', episode: 1 };
fs.writeFileSync(WORK + '/project.json', JSON.stringify(p, null, 2) + '\n', { flag: 'wx' });
