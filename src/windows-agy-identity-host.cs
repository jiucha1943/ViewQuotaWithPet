using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Threading;

// Fixed-purpose local reader. No network, credential writes or arbitrary targets.
public static class AgyIdentityHost {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Credential {
    public uint Flags, Type; public string TargetName, Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist, AttributeCount;
    public IntPtr Attributes; public string TargetAlias, UserName;
  }
  [DllImport("Advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("Advapi32.dll")] static extern void CredFree(IntPtr credential);
  static string ReadStoredCredential() {
    IntPtr pointer;
    if (!CredRead("gemini:antigravity", 1, 0, out pointer)) return null;
    try {
      Credential value = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
      if (value.CredentialBlobSize > 1024 * 1024) return null;
      byte[] bytes = new byte[value.CredentialBlobSize];
      try { Marshal.Copy(value.CredentialBlob, bytes, 0, bytes.Length); return Encoding.UTF8.GetString(bytes); }
      finally { Array.Clear(bytes, 0, bytes.Length); }
    } finally { CredFree(pointer); }
  }
  static object Identity(string raw) {
    if (String.IsNullOrWhiteSpace(raw)) return null;
    raw = raw.Trim();
    if (raw.StartsWith("go-keyring-base64:")) raw = Encoding.UTF8.GetString(Convert.FromBase64String(raw.Substring(18)));
    else if (raw.StartsWith("go-keyring-encoded:")) {
      string hex = raw.Substring(19); byte[] bytes = new byte[hex.Length / 2];
      try { for (int i = 0; i < bytes.Length; i++) bytes[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16); raw = Encoding.UTF8.GetString(bytes); }
      finally { Array.Clear(bytes, 0, bytes.Length); }
    }
    var data = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(raw);
    object tokenValue; if (data == null || !data.TryGetValue("token", out tokenValue)) return null;
    var tokens = tokenValue as Dictionary<string, object>; if (tokens == null) return null;
    object token; tokens.TryGetValue("refresh_token", out token);
    if (!(token is string) || String.IsNullOrEmpty((string)token)) tokens.TryGetValue("access_token", out token);
    if (!(token is string) || String.IsNullOrEmpty((string)token)) return null;
    string key; byte[] input = Encoding.UTF8.GetBytes((string)token);
    try { using (var hash = SHA256.Create()) key = BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "").ToLowerInvariant(); }
    finally { Array.Clear(input, 0, input.Length); }
    object email; data.TryGetValue("email", out email);
    return new { key = key, email = email is string && ((string)email).Length <= 254 ? (string)email : null };
  }
  static object ReadIdentity() {
    try { object result = Identity(ReadStoredCredential()); if (result != null) return result; } catch { }
    // Same fixed fallback as the CLI. No path is accepted from the caller.
    try {
      string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".gemini", "antigravity-cli", "antigravity-oauth-token");
      if (new FileInfo(file).Length <= 1024 * 1024) return Identity(File.ReadAllText(file));
    } catch { }
    return null;
  }
  public static int Main(string[] args) {
    if (args.Length != 0) return 2;
    Console.InputEncoding = new UTF8Encoding(false); Console.OutputEncoding = new UTF8Encoding(false);
    var json = new JavaScriptSerializer();
    using (var idle = new Timer(delegate { Environment.Exit(3); }, null, 60000, Timeout.Infinite)) {
      string command;
      while ((command = Console.ReadLine()) != null) {
        if (command == "close") return 0;
        if (command != "read") return 2;
        idle.Change(60000, Timeout.Infinite);
        object identity = ReadIdentity();
        Console.WriteLine(identity == null ? "{\"missing\":true}" : json.Serialize(identity)); Console.Out.Flush();
      }
    }
    return 0;
  }
}
