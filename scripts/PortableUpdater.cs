// Built with the Windows .NET Framework compiler. Run the copy in
// .deskbandit-update/<index hash>/ so the original can itself be replaced.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

class PortableUpdater {
    static string work = Path.GetDirectoryName(typeof(PortableUpdater).Assembly.Location);
    static string root = Path.GetDirectoryName(Path.GetDirectoryName(work));
    static string journal = Path.Combine(work, "journal");
    static string version = Path.GetFileName(work);

    static void Check(string dir) {
        if (Directory.Exists(dir) && (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Linked directories cannot be updated.");
    }

    static string Safe(string dir, string name) {
        if (!Regex.IsMatch(name, @"\A(?:(?:locales|resources)/)?[\w-]+(?:\.[\w-]+)*\z") ||
            Regex.IsMatch(name, @"(^|/)(data|con|prn|aux|nul|com\d|lpt\d)(\.|$)", RegexOptions.IgnoreCase))
            throw new IOException("Invalid update path.");
        string path = Path.Combine(dir, name);
        Check(dir);
        Check(Path.GetDirectoryName(path));
        if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Linked files cannot be updated.");
        return path;
    }

    static void Move(string from, string to) {
        Directory.CreateDirectory(Path.GetDirectoryName(to));
        for (int n = 0; ; n++) {
            try { File.Move(from, to); return; }
            catch (IOException) { if (n >= 30) throw; Thread.Sleep(150); }
        }
    }

    static void Restore() {
        string[] lines = File.ReadAllLines(journal);
        Array.Reverse(lines);
        foreach (string line in lines) {
            string name = line.Substring(1);
            string path = Safe(root, name);
            string old = Safe(Path.Combine(work, "old"), name);
            if (line[0] == '+' || File.Exists(old)) {
                if (File.Exists(path)) File.Delete(path);
                if (line[0] == '-') Move(old, path);
            }
        }
        File.Delete(journal);
    }

    static void Apply() {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string line in File.ReadAllLines(Path.Combine(work, "plan"))) {
            string[] fields = line.Split('\t');
            string name = fields[1];
            if (!seen.Add(name)) throw new IOException("Duplicate file.");
            string path = Safe(root, name);
            string staged = Safe(Path.Combine(work, "new"), name);
            string backup = Safe(Path.Combine(work, "old"), name);
            if (fields[0] != "-") {
                using (var digest = SHA512.Create())
                using (var stream = File.OpenRead(staged)) {
                    string hash = BitConverter.ToString(digest.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                    if (hash != fields[0]) throw new IOException("Update integrity check failed.");
                }
            }
            bool existed = File.Exists(path);
            if (File.Exists(backup)) throw new IOException("Backup still present.");
            File.AppendAllText(journal, (existed ? "-" : "+") + name + "\n", new UTF8Encoding(false));
            if (existed) Move(path, backup);
            if (fields[0] != "-") Move(staged, path);
        }
    }

    static Process Start(string args) {
        return Process.Start(new ProcessStartInfo(Path.Combine(root, "DeskBandit.exe"), args) {
            WorkingDirectory = root, UseShellExecute = false
        });
    }

    static int Main(string[] args) {
        if (!Regex.IsMatch(version, "^[a-f0-9]{64}$") ||
            Path.GetFileName(Path.GetDirectoryName(work)) != ".deskbandit-update") return 2;
        Check(root);
        Check(Path.GetDirectoryName(work));
        Check(work);
        if (File.Exists(journal)) {
            if (args.Length != 1 || args[0] != "--recover") return 3;
            Restore();
            return 0;
        }
        int pid;
        if (args.Length != 1 || !int.TryParse(args[0], out pid) || pid <= 0) return 2;
        try {
            using (var parent = Process.GetProcessById(pid)) {
                if (!parent.WaitForExit(60000)) return 4;
            }
        } catch (ArgumentException) { /* Parent already exited. */ }
        string ready = Path.Combine(work, "ready");
        try {
            File.Delete(ready);
            Apply();
            using (var child = Start("--deskbandit-update=" + version)) {
                for (int i = 0; i < 300 && !child.HasExited; i++) {
                    if (File.Exists(ready)) {
                        File.Delete(journal);
                        File.WriteAllText(Path.Combine(work, "complete"), "");
                        return 0;
                    }
                    Thread.Sleep(200);
                }
                if (!child.HasExited) { child.Kill(); child.WaitForExit(10000); }
            }
            throw new IOException("The new version did not start.");
        } catch (Exception error) {
            File.WriteAllText(Path.Combine(work, "failure.txt"), error.ToString());
            try {
                if (File.Exists(journal)) Restore();
                Start("--deskbandit-rollback");
            } catch {
                MessageBox.Show("请退出桌宠，使用升级目录中的 updater.exe --recover 恢复旧文件。\n" + work, "DeskBandit");
            }
            return 1;
        }
    }
}
