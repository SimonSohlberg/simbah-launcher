> The original spec for GitHub-release updates, implemented in Simbah Launcher 1.15 (the launcher is an Electron app:
> the C# sketch below is only an example). How it works today: README.md, "Updates from GitHub".

# Simbah Launcher: updates from private GitHub releases

Every Simbah app publishes each new setup as a GitHub release in its own **private** repo under the account `SimonSohlberg`. Examples are `SimonSohlberg/simbah-pc-optimizer`, release `v1.5.1`, with the asset `SimbahPCOptimizerSetup.exe`. The launcher checks these releases itself, on any PC, with a read-only GitHub token. The user only clicks **Update**.

## 1. Part for the user: create the token (once)

1. Sign in to github.com as **SimonSohlberg**.
2. Click your profile picture, then **Settings > Developer settings > Personal access tokens > Fine-grained tokens**, then **Generate new token**.
3. Fill in the form:
   - **Token name:** `Simbah Launcher`
   - **Resource owner:** SimonSohlberg
   - **Expiration:** the longest allowed, for example 1 year. Put a reminder in the calendar to make a new token before then.
   - **Repository access:** *All repositories*, so new apps work without a new token. If you want to limit it, use *Only select repositories* and pick the app repos.
   - **Permissions > Repository permissions > Contents:** *Read-only*. *Metadata: Read-only* is added automatically. Set nothing else.
4. Click **Generate token** and copy it. It starts with `github_pat_`, and GitHub shows it only once.
5. In Simbah Launcher, open **Settings > GitHub**, paste the token and click **Test**.

The token can only read your repos. It cannot change or delete anything. If it leaks, delete it on the same GitHub page and make a new one.

## 2. Launcher settings

- **Global:** GitHub token. Store it encrypted, see section 3.
- **Per app:** "GitHub repo" in the form `owner/repo`, for example `SimonSohlberg/simbah-pc-optimizer`. The existing "Setup file name" picks the asset, for example `SimbahPCOptimizerSetup`, compared without spaces, case or version numbers. The existing "Setup options" is used too, for example `/silent /progress {progressFile}`.
- If "GitHub repo" is empty, the app works as before: the update folders and the online feed.

## 3. Storing the token

- Never in plain text: not in settings.json, logs, crash reports or the window title.
- Use Windows DPAPI for the current user. In .NET: `ProtectedData.Protect(bytes, null, DataProtectionScope.CurrentUser)` from the `System.Security.Cryptography.ProtectedData` package. Write the result to `%APPDATA%\Simbah Launcher\github-token.bin`. Only the same Windows user on the same PC can decrypt it. Windows Credential Manager (`CredWrite`, target `SimbahLauncher:GitHub`) is just as good.
- In the UI, show the token masked (`github_pat_••••abcd`). Add a **Remove** button that deletes the file.

## 4. Checking for an update

Check when the launcher starts, every 15 minutes, and when the user clicks "Check for updates". With a token the limit is 5,000 calls per hour, so this is far below it.

```
GET https://api.github.com/repos/{owner}/{repo}/releases/latest
Authorization: Bearer <token>
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2022-11-28
User-Agent: SimbahLauncher
```

- `tag_name` (`"v1.5.1"`): strip the leading `v` and compare with `System.Version` against the installed `DisplayVersion` from the registry. A higher number means **Update available**.
- `assets[]`: pick the asset whose `name` matches "Setup file name". Keep its `url` (the API URL, not `browser_download_url`), `size` and `digest` (`"sha256:..."`, when GitHub provides it).
- `body`: the release notes. Show them in the update dialog.
- Errors:
  - `401`: "GitHub token is invalid or expired". Open Settings > GitHub.
  - `404`: wrong repo name, or the token has no access to it.
  - `403` or `429`: rate limit. Try again later.
  - No network: stay quiet and keep the current state.

## 5. Downloading and installing

```
GET {asset.url}
Authorization: Bearer <token>
Accept: application/octet-stream
User-Agent: SimbahLauncher
```

- GitHub answers with a `302` redirect to a temporary download address. Follow it **without** the Authorization header. .NET `HttpClient` removes the header on redirect by itself; other HTTP clients may need to do it by hand.
- Stream the file to `%TEMP%\SimbahLauncher\<App>\<asset name>`. Show the launcher's progress bar from bytes read compared with `asset.size`.
- If `digest` exists, compute the SHA-256 of the downloaded file and compare. On a mismatch, delete the file and show an error.
- Then do the same as for a setup found in the Desktop or Downloads folder:
  1. Ask the app to close, and wait up to the app's timeout.
  2. Run the setup with "Setup options", replacing `{progressFile}` with a temp file.
  3. Show its progress lines.
  4. Exit code `0` means done. `1223` means the user cancelled UAC. Any other code is an error.
  5. Start the app again if it was running.
- Delete the downloaded setup when it is done.

## 6. Minimal C# sketch

```csharp
static readonly HttpClient Http = new() { DefaultRequestHeaders = { { "User-Agent", "SimbahLauncher" }, { "X-GitHub-Api-Version", "2022-11-28" } } };

record Asset(string name, string url, long size, string? digest);
record Release(string tag_name, string? body, Asset[] assets);

static async Task<Release?> LatestAsync(string repo, string token)
{
    using var req = new HttpRequestMessage(HttpMethod.Get, $"https://api.github.com/repos/{repo}/releases/latest");
    req.Headers.Authorization = new("Bearer", token);
    req.Headers.Accept.ParseAdd("application/vnd.github+json");
    using var res = await Http.SendAsync(req);
    if (res.StatusCode == HttpStatusCode.NotFound) return null;           // no release yet, or no access
    res.EnsureSuccessStatusCode();                                        // 401 = bad or expired token
    return await res.Content.ReadFromJsonAsync<Release>();
}

static async Task DownloadAsync(Asset a, string token, string path, IProgress<double> progress)
{
    using var req = new HttpRequestMessage(HttpMethod.Get, a.url);
    req.Headers.Authorization = new("Bearer", token);
    req.Headers.Accept.ParseAdd("application/octet-stream");
    using var res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead); // follows the redirect, drops the token
    res.EnsureSuccessStatusCode();
    await using var src = await res.Content.ReadAsStreamAsync();
    await using var dst = File.Create(path);
    var buf = new byte[81920]; long done = 0; int n;
    while ((n = await src.ReadAsync(buf)) > 0) { await dst.WriteAsync(buf.AsMemory(0, n)); done += n; progress.Report((double)done / a.size); }
}
```

## 7. Test before you ship

1. Without a token, the GitHub check is skipped and everything else works as before.
2. With a valid token, an app whose release is newer than the installed version shows **Update available**, with the release notes.
3. Click **Update**: the progress bar shows the download and then the install. The app ends up on the new version. Settings > Apps shows it.
4. With a wrong token, the launcher shows "GitHub token is invalid or expired" and nothing crashes.
5. Search the settings files and logs for `github_pat_`. There must be no hits.
