#include <mach-o/dyld.h>
#include <libgen.h>
#include <limits.h>
#include <stdio.h>
#include <unistd.h>

int main(void) {
    char exe[PATH_MAX], path[PATH_MAX];
    uint32_t size = sizeof exe;
    if (_NSGetExecutablePath(exe, &size)) return 1;
    int n = snprintf(path, sizeof path, "%s/../Resources/launch.sh", dirname(exe));
    if (n <= 0 || n >= sizeof path) return 1;
    execl("/bin/bash", "bash", path, (char *)NULL);
    perror("Cannot start ASCII Cinema");
    return 1;
}
