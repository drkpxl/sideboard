# Sideboard 2 beta

To find the right entity ids for the options, open the `/setup` page of this add-on at `http://<your-ha-host>:8091/setup`.

This is a beta of Sideboard 2, a rewrite of the wall tablet day dashboard. It installs beside Sideboard 1.x without replacing it: it has its own name, its own options and its own port (8091, where 1.x uses 8090). Both can run at once, so the tablet can be pointed at either one.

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

## Install the beta beside 1.x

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
2. Open `http://<your-ha-host>:8091` in the kiosk browser on the tablet.
3. Open `/size` to pick the type size and `/probe` to check that the tablet's browser can play the alarm sound without a tap.

The port can be changed under **Network** on the **Configuration** tab.

## Go back to 1.x

1. Point the tablet back at `http://<your-ha-host>:8090`. Sideboard 1.x was never stopped or changed.
2. Stop **Sideboard 2 beta**. To remove it, select **Uninstall** on its **Info** tab.
3. To remove the beta repository too, open **Repositories** again and delete the entry that ends in `#v2`.

## Files

The beta maps the add-on configuration folder of Home Assistant, read and write, at `/config` in the container. Nothing is written there yet. It is reserved for a later phase.

## Problems

Report them at https://github.com/drkpxl/sideboard/issues and say which version of the add-on you have.
