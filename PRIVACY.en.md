# CHGK Preliminary Rating Privacy Policy

**English** | [Русский](PRIVACY.md)

Effective date: November 30, 2026.

CHGK Preliminary Rating is an open-source browser extension for estimating rating values on CHGK tournament pages. This policy explains what data the extension processes, where it sends requests, and where it stores settings.

## Summary

- The extension contains no advertising or telemetry.
- The developer does not receive or store user data.
- The extension does not sell data or provide it to advertising or analytics services.
- To perform its calculations, the extension requests public rating data only from `rating.chgk.gg`.
- Cookies and authentication data are not included in these requests.
- Settings and cached data are stored using browser-provided storage.

## Data processed by the extension

On supported pages, the extension may read the information required for its calculations:

- the tournament identifier, end date, and type;
- team identifiers, names, rosters, and results;
- player identifiers and ratings;
- the team and training roster selected by the user;
- the number of correctly answered questions entered by the user;
- rating model parameters and extension settings.

This data is used only within the extension to display a preliminary result. The complete contents of the tournament page, the number of correctly answered questions, and calculated results are not sent to the developer or to a developer-operated server.

## Network requests

To retrieve public rating data, the extension sends HTTPS GET requests to `rating.chgk.gg`. A request URL may contain:

- a rating release identifier;
- the identifier of a team shown on the tournament page or entered by the user;
- the identifier of a player in a team roster.

These requests are necessary to retrieve the rating release catalog, model parameters, base team rosters, and player ratings. The extension may send these requests automatically after a supported page is opened in order to restore the actual RG values of visible teams.

Requests use `credentials: "omit"`: the extension does not send `rating.chgk.gg` cookies, Tournament Site authentication data, or user credentials. As with any request to a website, the `rating.chgk.gg` server may receive standard network information, including the IP address, User-Agent, and request time. This information is processed under the control of the operator of `rating.chgk.gg`.

The list of allowed remote hosts is fixed in the extension's source code. The extension does not download or execute remotely hosted code.

## Data storage

User settings are stored with `browser.storage.sync`. If browser synchronization is enabled, the browser may synchronize these settings between devices in accordance with the browser provider's privacy policy.

Cached rating releases, model parameters, teams, and players are stored with `browser.storage.local`. They remain in the browser profile until the cache is cleared in the extension interface, the extension is removed, or its data is cleared through browser settings. A short-lived network response cache is also stored in the extension background process's memory.

The extension does not use a developer-operated cloud database and does not send stored settings to the developer.

## Supported websites

The extension runs only on explicitly listed websites:

- `rating.chgk.info`;
- `rating.pecheny.me`;
- `rating.pecheny.kz`;
- `rating.chgk.gg`.

Authentication on these websites takes place directly between the user and the relevant website. The extension does not read, store, or transmit passwords or authentication tokens.

## Deleting data

The local rating cache can be deleted using the cache clearing control in the extension settings. All data stored by the extension is also removed when the extension is uninstalled or its data is cleared using browser controls. Synchronized settings may additionally be retained by the browser's synchronization service and can be managed through that service's settings.

## Changes to this policy

If the extension's data handling practices change, this policy will be updated in the project repository. The effective date at the beginning of the document will also be updated.

## Contact

Privacy questions and issue reports can be submitted in the project repository:

https://github.com/stshishkin/chgk-preliminary-rating/issues

Extension source code:

https://github.com/stshishkin/chgk-preliminary-rating
