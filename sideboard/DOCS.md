# Sideboard 2 beta

To find the right entity ids for the options, open the `/setup` page of this add-on at `http://<your-ha-host>:8090/setup`.

This is a beta of Sideboard 2, a rewrite of the wall tablet day dashboard. It has its own name and its own options, and it serves the board on port 8090, the port Sideboard 1.x used. 1.x is left installed but stopped; to go back, start 1.x and change this add-on's port (see "Go back to 1.x").

## Add the repository

The beta lives on the `v2` branch of the repository. Add the repository with the branch name after a `#`:

```text
https://github.com/drkpxl/sideboard#v2
```

1. In Home Assistant go to **Settings**, **Apps** (called **Add-ons** in older versions) and select **Install app**.
2. In the top-right menu select **Repositories**.
3. Paste the address above, including `#v2`, and select **Add**.
4. Refresh the store page. **Sideboard 2 beta** appears under **Sideboard Add-on Repository (beta)**.

Home Assistant treats a repository with `#v2` as a different repository from the one without it, so this does not touch an add-on you installed from the main repository.

## Install the beta

1. Open **Sideboard 2 beta** and select **Install**.
2. The first install builds the image on the device, because no ready-made image is published yet. On a Raspberry Pi this takes several minutes, so leave the page open until it finishes. Updates build again.
3. Do not start it yet: copy your options first.

## Copy your 1.x options over

Every 1.x option still exists in 2 with the same name and meaning, so your 1.x settings carry over as they are.

1. Open the **Configuration** tab of Sideboard 1.x, open the menu with the three dots and select **Edit in YAML**. Copy all of it.
2. Open the **Configuration** tab of **Sideboard 2 beta**, select **Edit in YAML** the same way, replace the text with what you copied and select **Save**.
3. Switch back to the form to check it. Options that 1.x did not have keep their own default or stay off.

The options this beta starts with are one household's entities, so every entity id in a fresh install needs to be yours or cleared. The form is made of text fields because Home Assistant has no entity picker for add-on options, so type the ids, or find them on the `/setup` page. Options that the board can do without are hidden: select **Show unused optional configuration options** to see them.

An entity the board cannot read, such as a safety sensor that is misspelled or offline, shows as offline on the board.

## Point the tablet at it

1. Start **Sideboard 2 beta**.
2. Open `http://<your-ha-host>:8090` in the kiosk browser on the tablet.
3. Open `/size` to pick the type size and `/probe` to check that the tablet's browser can play the alarm sound without a tap.

The port can be changed under **Network** on the **Configuration** tab.

## Go back to 1.x

1. In this add-on's **Network** settings, change the host port from 8090 to, say, 8091.
2. Start **Sideboard 1.x** (its port stays 8090) and point the tablet at `http://<your-ha-host>:8090`.
2. Stop **Sideboard 2 beta**. To remove it, select **Uninstall** on its **Info** tab.
3. To remove the beta repository too, open **Repositories** again and delete the entry that ends in `#v2`.

## Files

The beta maps the add-on configuration folder of Home Assistant, read and write, at `/config` in the container. Only the editor uses it: it makes `interests.md` and `policy.md` there the first time it runs, and reads them again on every run. The editor's log, `editions.jsonl`, is kept in `/data`, which is private to the add-on.

## The editor

The editor is off by default. When it is on, the add-on gathers a short list of things it already knows (the weather, the next calendar events, headlines from the feeds you name and a few readings from the house) every `editor_minutes` minutes and asks one model whether any of them is worth one line on the wall right now. Picking nothing is the usual answer. The add-on checks the answer in code before anything is shown. The Emergency and Act now lines are never decided by the model.

To turn it on:

1. Set `editor_model` to one model name, and `editor_url` to an Ollama chat endpoint if it is not Ollama's cloud (a server on your network looks like `http://192.168.1.20:11434/api/chat`). Put the key for the endpoint in `editor_api_key` if it needs one. The key is sent only as a bearer key to that address, and it is never shown on a page or written to the log.
2. Set `news_feeds` to the entities that carry headlines: a feedreader `event` entity, or a sensor with a `titles` list. The `/setup` page lists the ones that fit. Up to eight headlines are used and no link is ever opened.
3. Set `editor_mode` to `shadow` first. The editor runs and keeps its log, and the board does not change. Open `/review` to see every run, what was sent and what the model answered. Set it to `live` when you like what it picks: the line is then put in the viewmodel as `layout.notable`.

What leaves the house on each run: the date, the weekday, the time, the screen showing, the Emergency and Act now lines (so the model does not repeat them), the candidates (plain sentences, with calendar event names and headlines), and the first 2000 characters of `interests.md` and of `policy.md`. No entity id, token, link, coordinate or address is sent.

Edit `interests.md` and `policy.md` in the `/config` folder of the add-on to say in plain words what your household cares about and how high the bar is. The editor reads them again on every run.

## Problems

Report them at https://github.com/drkpxl/sideboard/issues and say which version of the add-on you have.
