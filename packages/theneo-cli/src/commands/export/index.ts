import { Command } from 'commander';
import { getProfile } from '../../context/auth';
import { createTheneo } from '../../core/theneo';
import { getProject, getProjectVersion } from '../../core/cli/project/project';
import { isInteractiveFlow } from '../../utils';
import { tryCatch } from '../../utils/exception';
import { confirm } from '@inquirer/prompts';
import { isDirectoryEmpty, pruneStaleExportFiles } from '../../utils/file';
import { ProjectVersion } from '@theneo/sdk';
import { saveOpenapiSpec } from '../../core/cli/export/openAPISpecConvertor';
import { createSpinner, Spinner } from 'nanospinner';
import chalk from 'chalk';

function handleExportError(
  spinner: Spinner,
  errorMsg: string,
  tabSlug?: string
): void {
  const coreMsg = errorMsg
    .replace(/^"?(Error while exporting[^:]*:\s*)/i, '')
    .replace(/^"|"$/g, '')
    .trim();

  if (
    tabSlug &&
    (coreMsg.includes('not found') || coreMsg.includes('no tabs'))
  ) {
    if (coreMsg.includes('no tabs') || coreMsg.includes('no tabs configured')) {
      spinner.error({
        text: chalk.red('✖ Project has no tabs configured'),
      });
      console.log(
        chalk.dim('\nTip:'),
        chalk.yellow('Export the full project first without --tab flag')
      );
    } else {
      const availableTabsMatch = coreMsg.match(
        /Available tabs:\s*([^\n"}\]]+)/
      );
      const availableTabs = availableTabsMatch?.[1]?.trim();
      const tabLabel = `'${tabSlug}'`;
      spinner.error({
        text: chalk.red(
          `✖ Tab ${chalk.yellow(tabLabel)} not found in project`
        ),
      });
      if (availableTabs && availableTabs.length > 0) {
        console.log(chalk.dim('\nAvailable tabs:'), chalk.cyan(availableTabs));
      } else {
        console.log(
          chalk.dim('\nTip:'),
          chalk.yellow('Run export without --tab to see all available tabs')
        );
      }
    }
  } else if (
    coreMsg.toLowerCase().includes('unauthorized') ||
    coreMsg.includes('401')
  ) {
    spinner.error({
      text: chalk.red('✖ Unauthorized: invalid or expired API key'),
    });
    console.log(
      chalk.dim('\nRun:'),
      chalk.cyan('theneo login'),
      chalk.dim('to re-authenticate')
    );
  } else {
    spinner.error({ text: chalk.red(`✖ Export failed: ${coreMsg}`) });
  }
}

export function removePreviousExportFiles(
  options: { dir: string; clean: boolean; tab: string | undefined },
  sectionContents: { fileName: string }[]
): string[] {
  if (!options.clean || options.tab) {
    return [];
  }
  return pruneStaleExportFiles(
    options.dir,
    sectionContents.map(section => section.fileName)
  );
}

function reportRemovedFiles(removed: string[]): void {
  if (removed.length === 0) {
    return;
  }
  const label = `${removed.length} file${removed.length === 1 ? '' : 's'}`;
  console.log(chalk.dim('Removed from a previous export:'), chalk.cyan(label));
}

export function initExportCommand(program: Command): Command {
  return program
    .command('export')
    .option('--key <project-slug>', 'project slug - deprecated')
    .option('--project <project-slug>', 'project slug')
    .option(
      '--versionSlug <version-slug>',
      'version slug to get the exported data for - deprecated'
    )
    .option('--projectVersion <version-slug>', 'Version slug')
    .option(
      '--workspace <workspace-slug>',
      'Enter workspace slug where the project should be created in, if not present uses default workspace'
    )
    .option(
      '--profile <string>',
      'Use a specific profile from your config file.'
    )
    .option(
      '--dir <directory>',
      'directory location where the project will be exported',
      'docs'
    )
    .option(
      '--publishedView',
      'By default it will export data from editor, pass this flag to get published project data',
      false
    )
    .option('--force', 'Overwrite existing files without prompting', false)
    .option(
      '--no-clean',
      'Keep files from a previous export that this one no longer produces'
    )
    .option('--openapi', 'Export as OpenAPI spec')
    .option(
      '--format <format>',
      'exported OpenAPI spec format (yaml or json)',
      'yaml'
    )
    .option('--tab <tab-slug>', 'Export specific tab only (optional)')
    .action(
      tryCatch(
        async (options: {
          key: string | undefined;
          project: string | undefined;
          workspace: string | undefined;
          profile: string | undefined;
          dir: string;
          versionSlug: string | undefined;
          projectVersion: string | undefined;
          publishedView: boolean | undefined;
          force: boolean | undefined;
          clean: boolean;
          openapi: boolean | undefined;
          format: 'yaml' | 'json';
          tab: string | undefined;
        }) => {
          const profile = getProfile(options.profile);
          const theneo = createTheneo(profile);
          const isInteractive = isInteractiveFlow(options);
          const project = await getProject(theneo, {
            projectKey: options.key || options.project,
            workspaceKey: options.workspace,
          });

          const version: ProjectVersion | null = await getProjectVersion(
            theneo,
            project,
            options.versionSlug || options.projectVersion,
            isInteractive
          );

          if (!isDirectoryEmpty(options.dir) && !options.force) {
            if (process.env.CI) {
              console.error(
                chalk.red(
                  `✖ The directory ${chalk.yellow(options.dir)} is not empty. Please provide an empty directory`
                )
              );
              process.exit(1);
            }
            const shouldContinue = await confirm({
              message: `The directory ${options.dir} is not empty. Export will overwrite existing files and remove pages from a previous export that no longer exist (use --no-clean to keep them). Continue?`,
            });
            if (!shouldContinue) {
              console.log(chalk.dim('Export cancelled'));
              return;
            }
          }

          // Enhanced spinner with context
          const exportType = options.openapi ? 'OpenAPI spec' : 'documentation';
          const spinnerText = options.tab
            ? `Exporting tab ${chalk.cyan(options.tab)} as ${exportType}...`
            : `Exporting ${exportType}...`;
          const spinner = createSpinner(spinnerText).start();

          const res = await theneo.exportProject({
            projectId: project.id,
            dir: options.dir,
            versionId: version?.id,
            shouldGetPublicViewData: options.publishedView,
            openapi: options.openapi,
            tabSlug: options.tab,
          });

          if (res.err) {
            handleExportError(spinner, res.error.message, options.tab);
            process.exit(1);
          }

          let pruned: string[] = [];
          if (options.openapi) {
            saveOpenapiSpec(res.unwrap(), options.dir, options.format);
          } else {
            pruned = removePreviousExportFiles(
              options,
              res.unwrap().sectionContents
            );
          }

          const successMsg = options.tab
            ? `✔ Tab ${chalk.cyan(options.tab)} exported successfully!`
            : '✔ Project exported successfully!';

          spinner.success({
            text: chalk.green(successMsg),
          });

          console.log(chalk.dim('Export location:'), chalk.cyan(options.dir));
          reportRemovedFiles(pruned);
          if (options.openapi) {
            console.log(
              chalk.dim('Format:'),
              chalk.cyan(options.format.toUpperCase())
            );
          }
        }
      )
    );
}
