# Open Responses Playground

[![Desktop](./public/screenshots/desktop-dark.png)](./public/screenshots/desktop-dark.png)

Open Responses Playground is a single page application for experimenting with OpenAI `/v1/responses` compatible web servers.

It is based on [`abetlen/open-chat-playground`](https://github.com/abetlen/open-chat-playground) and keeps the same local-first browser workflow.

It supports:

- Markdown rendering.
- Responses create parameter controls.
- Raw Responses tools and `tool_choice` JSON.
- Function call display.
- Image input content.
- Audio file input content.
- Custom base URLs for compatible Responses API servers.
- Dark mode.
- Streaming Responses API output.

# Setup

```bash
git clone git@github.com:abetlen/open-responses-playground.git
cd open-responses-playground
npm install
npm run dev
```

Then visit [http://localhost:3000/open-responses-playground](http://localhost:3000/open-responses-playground) in your browser.

# Configuration

Open the settings dialog in the app and set your API key.

Leave the base URL blank to use `https://api.openai.com/v1`.

Set a base URL only when using another `/v1/responses` compatible server.

# License

This project is licensed under the MIT License.
