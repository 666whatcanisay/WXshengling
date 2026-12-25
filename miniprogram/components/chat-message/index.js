const { messageNodes } = require('../../utils/chatUi');
Component({
  properties: { content: { type: String, value: '', observer(value) { this.setData({ nodes: messageNodes(value) }); } } },
  data: { nodes: [] },
});
